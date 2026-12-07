# Deployment

Two stages. **Stage 1:** everything runs on a laptop with mock services and sample data (the demo).
**Stage 2:** the same containers run on AWS. The company's platform team adapts stage 2 to its own accounts,
network and Okta; nothing in the code assumes a specific AWS account layout.

## Database: Amazon RDS for PostgreSQL

| Option | Verdict |
|---|---|
| **RDS PostgreSQL, single-AZ, `db.t4g.micro` → `small`** | **Use this.** Relational data (rotations, days, MRs, assignments, decisions) and SQL metrics fit Postgres; the job queue lives in it too (no Redis, no SQS needed); `pgvector` is available for memory search. Roughly $13 to $25 a month plus storage. Move to Multi-AZ only if the team decides the tool is critical. |
| Aurora Serverless v2 | Scales to near zero when idle, but a paused database takes seconds to wake, which hurts webhooks and the 08:45 run; at a steady low load it costs more than a small RDS instance. Revisit only if load becomes spiky. |
| DynamoDB | Cheapest at rest, but metrics, joins, the audit log and the job queue all get harder. Wrong shape for this data. |
| Postgres on the app server | Cheapest, but backups, patching and upgrades become your problem. Fine for a demo box, not for the company. |

Daily automated backups (7 days) and storage autoscaling from 20 GB gp3. Workload is tiny: about 18 to 35 MRs a
week per repo.

## Recommended AWS shape (stage 2)

```
             Okta (OIDC)                      GitLab ──webhooks──┐   Slack ──interactions──┐
                 │                                                ▼                         ▼
 browser ──► CloudFront ──/*──────► S3 (Next.js static export)
                 └──/api/*───────► ALB (company's shared one if available) ──► ECS Fargate: api (FastAPI)
                                                                               ECS Fargate: worker (Procrastinate)
                                                                                    │          │
                                                RDS PostgreSQL ◄────────────────────┘          ├─► Bedrock (Claude)
                                                Secrets Manager ◄── tokens, OIDC secret         ├─► SES (email)
                                                CloudWatch Logs                                 └─► Google Calendar, Jira
```

- **Compute: ECS Fargate on ARM (Graviton)**, one image, two services: `api` (0.25 vCPU, 0.5 GB, 1 task) and
  `worker` (0.25 vCPU, 0.5 GB, 1 task). Containers keep the local demo and AWS identical, avoid Lambda cold
  starts on webhooks and the 3-second Slack acknowledgement, and keep long-lived Postgres connections simple.
- **Frontend: static Next.js export on S3 behind CloudFront.** The dashboard needs no server rendering, so it
  costs cents and loads fast. CloudFront also routes `/api/*` to the ALB, so the browser sees one origin (no CORS,
  one session cookie).
- **Sign-in:** the backend runs the OIDC flow against Okta (any OIDC issuer). If the company's ingress already
  authenticates (e.g. ALB OIDC auth or an internal proxy), the backend can trust its identity header instead;
  both are config switches.
- **LLM: Amazon Bedrock** in the company account, so MR and ticket text stays inside AWS. A short summary per MR
  is a few cents a week at this volume.
- **Email: SES.** **Secrets: Secrets Manager**, injected into the tasks as environment variables.
- **Scheduling:** the worker ticks every minute; the core decides what is due per rotation and time zone. No
  EventBridge rules to manage. (If the platform team prefers, an EventBridge Scheduler rule can call
  `/internal/tick` instead.)

## Rough monthly cost (eu-west-1, list prices, verify with the AWS Pricing Calculator)

| Item | Approx. per month |
|---|---|
| Fargate ARM, 2 tasks × 0.25 vCPU / 0.5 GB, always on | $15 |
| Application Load Balancer (skip if a shared company ALB is used) | $18 to $22 |
| RDS PostgreSQL db.t4g.micro single-AZ + 20 GB gp3 + backups | $15 to $18 |
| Secrets Manager (about 8 secrets) | $3 |
| CloudFront + S3 + CloudWatch Logs (low volume) | $2 to $5 |
| Bedrock (Claude, ~150 short calls a month) | $1 to $5 |
| SES | under $1 |
| **Total** | **about $55 to $70**, or about $35 to $45 on a shared ALB |

**Cost traps to avoid:** a NAT gateway (about $35 a month plus data) just so tasks can reach Slack, GitLab and
Google. Either run tasks in public subnets with no inbound access except from the ALB, or use the company's
existing egress. Also keep CloudWatch log retention at 30 days.

**Cheaper alternative** (personal demo account only): one `t4g.small` EC2 instance running the same docker
compose with Postgres in a container, about $15 a month. Not for the company.

## Stage 1: local

`docker compose up` starts Postgres, `api`, `worker`, `web` (Next.js dev server or the static build behind the
api), Mailpit (catches email) and the mock services. See `DEMO.md`.

## Infrastructure as code

Terraform under `deploy/aws/` (the receiving team already works in Terraform): modules for network
references (passed in, not created), RDS, ECS services, ALB target group, S3 + CloudFront, Secrets Manager
entries (names only), SES identity, IAM roles with least privilege (Bedrock invoke on one model, SES send,
read the listed secrets). Every account-specific value is a variable.
