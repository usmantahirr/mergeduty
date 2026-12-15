# Deployment

## Local verification

For the internal handoff see [START-HERE.md](../START-HERE.md). The independent watch command can query a single GitLab.com project read-only. The dashboard supports a local, single-process preview using sample data. The infrastructure described below is a design for future deployment. The local preview does not provision AWS, run a Postgres migration or connect the dashboard to live services.

After `make install`, run `make check`, then `make build` and `make smoke`. The smoke check runs FastAPI in-process, checks deep links against the actual exported HTML, loads the referenced assets and exercises two disposable state directories in sequence. It never needs a listening port.

For a separate local preview, run the following from the repository root. Keep the directory for as long as you want the preview history.

```sh
preview_dir="$(mktemp -d)"
export MERGEDUTY_STATE_FILE="$preview_dir/state.json"
export MERGEDUTY_AUTH_STATE_FILE="$preview_dir/auth.json"
export MERGEDUTY_DEMO_MODE=true MERGEDUTY_AUTH_MODE=dev
make preview
```

Open [sign-in](http://127.0.0.1:8000/sign-in). In another terminal, run `make journeys` on the fresh sample and `A11Y_BASE=http://127.0.0.1:8000 make a11y`. The browser commands require Chrome. Set `CHROME_PATH` when the executable is outside the default macOS location. The journeys compare six accounts on desktop and phone. The accessibility check covers both themes and reports page overflow and text contrast.

Keep the demo on loopback. Developer sign-in intentionally allows switching personas. Each separate installation needs its own process, state file and authentication file. Never point two workers at the same files. The rotation name is a display setting. The app has no hosted tenant routing or shared database. Password sign-in does not switch the sample data sources to real systems.

## Planned repository layout

```
deploy/
  docker/Dockerfile                    multi-stage: Node builds web/, slim Python image runs FastAPI
  compose/local.yml                    mergeduty + postgres + mock-oidc + mailpit (demo, no secrets)
  compose/prod.yml                     mergeduty + postgres (+ caddy, only for the standalone option)
  scripts/deploy.sh                    on the machine: pull tag, run migrations, restart, health check, roll back on failure
  scripts/backup.sh                    on the machine: pg_dump → S3, run nightly by a systemd timer
  terraform/
    modules/mergeduty/                 everything below, one module
      main.tf  ec2.tf  storage.tf  iam.tf  network.tf  ssm.tf  alarms.tf  cloud-init.yaml.tftpl
      variables.tf  outputs.tf
    envs/demo/main.tf                  personal/demo account: default VPC, standalone HTTPS via Caddy
    (envs/company/ lives only in the company fork: their VPC, subnets, ALB, domain)
```

## Local (stage 1)

```bash
make up          # docker compose -f deploy/compose/local.yml up --build
make seed        # load sample-data/out into Postgres
make demo-reset  # wipe and reseed
```
Open http://localhost:8000 and sign in through the mock Okta as any sample person. Max is the manager; the
bootstrap admin for local is `admin@example.com`.

## AWS (stage 2): what Terraform creates

| Resource | Why | Approx. cost a month (eu-west-1, list) |
|---|---|---|
| EC2 `t4g.small`, Amazon Linux 2023, ARM | Runs the app and Postgres in Docker | ~$12 |
| EBS gp3 20 GB, encrypted, for `/data` | Postgres data survives instance replacement | ~$2 |
| S3 bucket for backups | Nightly `pg_dump`, versioned, 30-day expiry, `prevent_destroy` | cents |
| SSM Parameter Store (SecureString) | Secrets: GitLab token, Slack tokens, Okta client secret, Jira token, SMTP, LLM key | free (standard tier) |
| IAM instance role | SSM access, read `/mergeduty/*` parameters, write the backup bucket, optional Bedrock invoke and SES send | free |
| Security group | 443 in only from the ALB (company) or from allowed CIDRs (standalone); no port 22 | free |
| CloudWatch alarm | Instance status check fails → auto-recover the instance | cents |
| Optional: Route 53 record | Standalone option only | $0.50 per zone |

**Total: about $15 a month.** Verify with the AWS Pricing Calculator before quoting it.

Choices that keep it simple and safe:
- **No SSH.** Access and deploys go through SSM (Session Manager and Run Command). No keys to manage, no open
  port.
- **Secrets never in Terraform state.** Terraform creates the parameter names with a placeholder and
  `ignore_changes`; an operator sets the real values once (`aws ssm put-parameter ...`). At boot and on every
  deploy, `deploy.sh` reads them into an in-memory env file.
- **Data on its own volume.** Replacing the instance (new AMI, bigger size) re-attaches the same EBS volume.
- **HTTPS, two options:** behind the company's existing load balancer or proxy (preferred; the security group
  only admits it), or standalone with Caddy and Let's Encrypt on a DNS name (demo).

### Terraform variables

| Variable | Example | Notes |
|---|---|---|
| `name` | `mergeduty` | Prefix for every resource |
| `vpc_id`, `subnet_id` | company values | Demo env uses the default VPC |
| `instance_type` | `t4g.small` | |
| `ingress_mode` | `alb` or `standalone` | |
| `alb_security_group_id` | company value | When `ingress_mode = alb` |
| `allowed_cidrs` | `["203.0.113.0/24"]` | When standalone |
| `domain_name` | `mergeduty.example.com` | Used for Okta redirect URI and Caddy |
| `image` | `registry.gitlab.example.com/tools/mergeduty` | Container registry path |
| `admin_email` | `admin@example.com` | Written to SSM as `BOOTSTRAP_ADMIN_EMAIL` (AC-2: admin and manager) |
| `enable_bedrock`, `enable_ses` | `true` | Adds the IAM permissions |
| `backup_retention_days` | `30` | |

Outputs: instance ID, URL, the Okta redirect URI to paste into the Okta app
(`https://<domain>/auth/callback`), the backup bucket name, and the list of SSM parameters to fill.

## First deploy, step by step

1. `cd deploy/terraform/envs/<env> && terraform init && terraform apply`.
2. Fill the SSM parameters printed in the outputs (GitLab token, Slack tokens, Okta client ID and secret, Jira
   token, SMTP or SES sender, LLM settings).
3. Open the one-time setup link printed in the logs, sign in as the bootstrap admin, and create the team's accounts in People. (Phase 2: create the Okta OIDC Web app with the printed redirect URI instead.)
4. Run the GitLab CI deploy job (or `aws ssm send-command` with `deploy.sh <tag>`).
5. Open the URL and sign in with the bootstrap admin email. MergeDuty opens Settings with a setup checklist:
   connect GitLab (test connection), Slack (test DM), Jira, calendar, add the repo, import CODEOWNERS, add
   people, set the manager, set the pool order, choose shadow mode.
6. Run in shadow mode for two weeks, then switch it on.

## Shipping new versions (GitLab CI)

```
test     ruff, pyright, pytest (with a Postgres service), web typecheck + lint
build    docker build → push registry:<commit-sha> and :main
deploy   (main, manual approve) aws ssm send-command → deploy.sh <commit-sha>
infra    (manual, only when deploy/terraform changes) terraform plan → apply
```

`deploy.sh`: pull the image; run Alembic migrations (additive only); restart; poll `/health` for 60 s; if it
fails, restart the previous tag and exit non-zero so the pipeline goes red.

## Backups and restore

- Nightly `pg_dump` to S3 (systemd timer), plus the EBS volume itself.
- Restore: `scripts/restore.sh <s3-key>` into an empty database, restart. Tested in milestone 12 and again
  before go-live.
- If everything is lost: `terraform apply`, restore the latest dump, deploy. GitLab still holds the MRs, and the
  poll rebuilds anything newer than the dump.

## Moving it into the company

The company fork adds `envs/company/main.tf` with their VPC, subnet, ALB, domain and registry, keeps everything
else, and runs the same steps. If they prefer containers on their own platform (ECS or Kubernetes) with RDS,
the same image runs there with `DATABASE_URL` pointing at RDS; only the Terraform env changes.

## Set up Slack without an app (webhook mode)

Use this when the workspace won't approve a Slack app yet. It needs a paid Slack plan (Workflow Builder webhook
triggers), and workspace admins can block members from building workflows, so check that first.

1. In Slack, open Workflow Builder and create a workflow that starts **From a webhook**.
2. Add three variables, all of type text: `text`, `user` and `link`. For the DM workflow make `user` a Slack user
   (member ID).
3. Add a **Send a message** step:
   - Channel posts: send to the team channel; the message is the `text` variable.
   - DMs: send to the person in `user`; the message is the `text` variable.
4. Publish each workflow and copy its webhook URL (it starts with `https://hooks.slack.com/triggers/`).
5. In MergeDuty, open Settings › Messages and modes, pick **Webhooks**, paste each URL and save. The URL is shown
   masked from then on; paste a new one to replace it.
6. On Connections, press **Send test** for each URL and check the message arrives.

Buttons can't be sent this way, so they arrive as links to MergeDuty that open the action ready to confirm. The
per-MR post can't be edited or threaded: later events arrive as new posts that start "Update on !n:". Failed posts
are retried with backoff and then listed under Failed deliveries on Connections.

## Exact destroy detection: the mergeduty-plan CI job (decided 7 Dec)

MergeDuty does not depend on a plan job that may or may not exist in a team's CI. It ships its own:
`ci/mergeduty-plan.gitlab-ci.yml`. A Terraform repo adds it with `include:` and lists its workspace directories
in `MERGEDUTY_PLAN_DIRS` (see the comment at the top of the file). The job runs `terraform plan -out` and
`terraform show -json` on merge request pipelines and saves `mergeduty-plan.json` for 30 days. It never applies
and is `allow_failure: true`, so it never blocks a merge.

MergeDuty reads only that artifact, from `refs/merge-requests/:iid/head`, and uses it only if: the pipeline SHA is
the MR's head SHA, the pipeline succeeded, `format_version` is supported, and it is not older than the latest push
(`domain/plan_facts.plan_trust`). Otherwise destroys come from the diff and the review bot and are labelled
"estimated", with the reason ("no mergeduty-plan job", "plan is from an older commit") on Connections and MR detail.

A team that already runs a plan-summary bot does not need this job: MergeDuty reads that bot's note for the head
commit (EXISTING-BOTS §8). Source order: this artifact, then the plan-summary note, then the diff ("estimated").

### GitLab: GitLab.com with SAML SSO (decided 8 Dec 2026, replaces "self-managed")

The target is GitLab.com, with the company's own top-level group behind SAML SSO (an enterprise group, not GitLab
Dedicated). What that means:

- **Credential:** a service account or a group access token on the top-level group. A person's own read-only token
  is acceptable for a pilot only, stored as a secret and replaced before rollout.
  Personal tokens depend on that person's SSO session and break when they leave. Scopes: `read_api` to watch,
  `api` once any repo is taken over (setting reviewers, posting the sticky comment). Role: Developer. Enter the
  expiry date at setup; Connections warns 14 days before it.
- **Polling by default:** GitLab.com can't reach a private EC2 machine. Webhooks (Merge request and Note events) are
  faster, but they need a public endpoint and a project maintainer to set them up, so they stay optional. Polling every 2 minutes with `updated_after` is the source of truth anyway (O-1).
- **Rate limits:** GitLab.com limits each user's authenticated API calls. One service account, incremental polling
  (`updated_after`, per-MR detail calls only for MRs that changed) and an ETag/`If-None-Match` cache keep a 5-repo
  team far below the limit. Back off on `429` using `Retry-After`.
- **Premium features may exist** on an enterprise group (`approval_state`, multiple reviewers, approval rules). Use them
  when the API answers and fall back to the basic `approvals` endpoint when it doesn't. Never require them.
- "Request information" stays a comment and CODEOWNERS is read as a file.
- Existing bots on the MRs: see `docs/EXISTING-BOTS.md` (watching by default, take over per repo).
