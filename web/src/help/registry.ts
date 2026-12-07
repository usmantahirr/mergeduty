/**
 * Help for every widget (PRD H-1): one entry per widget id, four short lines, under 60 words.
 * Panel headers and chart panels require a `help` id of this type, so a widget without an entry does not compile
 * (`make check` runs tsc). Sources follow docs/audit-2026-12-07.html and docs/MESSAGE-TEMPLATES.md.
 */
export type HelpEntry = { what: string; why: string; source: string; use: string };

export const HELP = {
  "today.duty": {
    what: "Today's merge master and secondary, who is out, and tomorrow's pair.",
    why: "Every MR needs one named owner today.",
    source: "Rotation plan; out-of-office from Google Calendar or set here. Updated on every change.",
    use: "The master hands over if they can't do it; a manager reassigns the day.",
  },
  "today.figures": {
    what: "Open MRs, the oldest wait, what is assigned to you, and MRs past the target once one is set.",
    why: "Shows whether today's queue is under control.",
    source: "GitLab open MRs, checked every 2 minutes; waits in working hours.",
    use: "Start with the oldest or flagged MR.",
  },
  "today.queue": {
    what: "Every open MR, most urgent first: escalations, undeclared destroys, missing information, then the longest wait.",
    why: "The order the master should work in.",
    source: "GitLab MRs and plan artifacts, Claude's review notes, the checklist. Checked every 2 minutes.",
    use: "Open the first row; amber or red waits are past half or all of the target.",
  },
  "today.latest": {
    what: "The three latest things MergeDuty did: assignments, messages, decisions.",
    why: "Confirms the 08:45 run and recent actions happened.",
    source: "MergeDuty's own log.",
    use: "Open the audit log for everything else.",
  },
  "mr.summary": {
    what: "The five-line summary, the same text as MergeDuty's comment on the MR.",
    why: "Lets the approver decide without reading the whole plan.",
    source: "Plan artifact, path rules, Claude's review notes, Jira. Line 1 is the title unless the summary writer is on.",
    use: "A red top line means request information first.",
  },
  "mr.plan": {
    what: "What the plan destroys or replaces, rated by risk, and whether the MR declared it.",
    why: "An unnoticed destroy of shared infrastructure is the worst outcome.",
    source: "The mergeduty-plan job's artifact on the MR's latest commit; otherwise estimated from the diff.",
    use: "Undeclared means ask the author before anything else.",
  },
  "mr.bot": {
    what: "Counts of the Claude review bot's findings, and the open high and medium ones.",
    why: "Shows what the AI review still flags.",
    source: "The bot's GitLab notes and discussions, with their resolved state.",
    use: "Open the thread in GitLab to read or resolve it.",
  },
  "mr.checklist": {
    what: "Required fields missing from the MR description or its ticket.",
    why: "The reviewer can't decide without them.",
    source: "The MR description's headings, then the Jira ticket. Rules set in Settings.",
    use: "The author already got a DM; request information if it stays missing.",
  },
  "mr.hint": {
    what: "One similar MR decided before, and how it went.",
    why: "Past decisions on the same module often repeat.",
    source: "MergeDuty's memory of decided MRs in this repo: resource types, paths, areas.",
    use: "Mark it not useful if it misleads; two votes hide it.",
  },
  "mr.timeline": {
    what: "Opened, reviewed by the bot, assigned (with reason), decided, merged.",
    why: "Explains where an MR waited.",
    source: "GitLab events and MergeDuty's assignments.",
    use: "Check the assignment reason when an MR landed with the wrong person.",
  },
  "mr.comments": {
    what: "Comments MergeDuty posted on the MR, such as requests for information.",
    why: "Shows exactly what the author was asked.",
    source: "MergeDuty's notes on the MR in GitLab.",
    use: "Follow up in GitLab if the author hasn't answered.",
  },
  "rotation.calendar": {
    what: "Who is merge master and secondary each working day, 90 days back and 30 ahead.",
    why: "Plans cover and keeps duty fair.",
    source: "Rotation plan from the pool order; out-of-office from Google Calendar or set here.",
    use: "Managers drag a person onto a day to reassign, or a day onto a day to swap.",
  },
  "rotation.day": {
    what: "The selected day's pair and how it was set.",
    why: "Changes here pin the day: recomputing never moves it.",
    source: "Rotation plan and manager overrides.",
    use: "Pick people and save; the people affected get a DM.",
  },
  "rotation.fairness": {
    what: "Days as merge master per person over the next 30 days.",
    why: "Duty should be shared evenly.",
    source: "Rotation plan; out-of-office days in brackets.",
    use: "If someone is far above the fair share, change the pool order or a day.",
  },
  "rotation.pool": {
    what: "The people in the rotation, ready to drag onto a day.",
    why: "Reassigning by drag is faster than editing each day.",
    source: "People and pool.",
    use: "Drop on the master or secondary line of a future day.",
  },
  "insights.figures": {
    what: "Median first-review wait, time waiting on authors, missing fields per MR.",
    why: "The three numbers that say if reviews got faster and MRs better.",
    source: "GitLab MRs, comments and approvals; working hours; bots don't count.",
    use: "Compare with before launch.",
  },
  "insights.waits": {
    what: "MRs that arrived each week and the median wait for a first human review.",
    why: "Shows whether busy weeks bring long waits back.",
    source: "GitLab MRs, comments and approvals; working hours.",
    use: "If waits rise with arrivals, lower the overflow threshold.",
  },
  "insights.stages": {
    what: "Median time spent in each stage of an MR's life.",
    why: "Shows whether time goes to us or to authors.",
    source: "Assignments, first human review, information requests and approvals.",
    use: "If authors dominate, coach the requesting teams.",
  },
  "insights.missing": {
    what: "Share of MRs missing each required field, before launch and in the last 4 weeks.",
    why: "Shows whether the checklist teaches authors.",
    source: "The checklist on each MR's description and ticket.",
    use: "Rewrite the template section for the field that stays high.",
  },
  "insights.target": {
    what: "Share of MRs first-reviewed within the turnaround target.",
    why: "The team's promise to other teams.",
    source: "Waits in working hours against the target in Settings.",
    use: "Set a target with the team first; then watch it weekly.",
  },
  "insights.heatmap": {
    what: "When MRs arrive, by weekday and hour.",
    why: "The morning message should come before the first wave.",
    source: "GitLab MR ready times, rotation time zone.",
    use: "Move the notify time in Settings if the waves shift.",
  },
  "team.tiles": {
    what: "Undeclared destroys, protected infrastructure hit, and open MRs with a destroy.",
    why: "The risk the owning team carries.",
    source: "Plan artifacts and the risk rules in Settings.",
    use: "Open the destroy watch for the MRs behind each number.",
  },
  "team.watch": {
    what: "Every delete or replace, open ones first, with risk, reason and outcome.",
    why: "Nothing that destroys shared infrastructure should pass unnoticed.",
    source: "Plan artifacts; reason is the matched rule plus the bot's finding on the same file.",
    use: "Check open rows today; tighten rules if the same kind keeps coming.",
  },
  "team.risk": {
    what: "MRs with a destroy each week, by highest risk, with undeclared ones marked.",
    why: "Shows whether risky changes are growing.",
    source: "Plan artifacts and risk rules.",
    use: "Brief the team that sends undeclared destroys.",
  },
  "team.outcomes": {
    what: "Each requesting team's MRs by first decision: approved, information requested, escalated.",
    why: "Shows which teams send work that needs more back and forth.",
    source: "Decisions recorded in GitLab and MergeDuty; team from GitLab groups or People.",
    use: "Talk to that team's lead.",
  },
  "team.teams": {
    what: "MRs, destroys, undeclared destroys, missing fields and waits per requesting team.",
    why: "For coaching other teams, not blame.",
    source: "GitLab MRs; team from GitLab group or set in People.",
    use: "Click a row to see its MRs.",
  },
  "team.load": {
    what: "First reviews per engineer, against a fair-share band.",
    why: "Balances load; visible only to the person, their manager and admins.",
    source: "First human comments and approvals in GitLab.",
    use: "Change the pool order if someone stays outside the band.",
  },
  "people.pool": {
    what: "Everyone in the rotation, in duty order, with problems and status.",
    why: "Order decides who is paired: each day's secondary leads the next day.",
    source: "People table; problems from Slack and Google Calendar checks.",
    use: "Drag to reorder; put a new joiner after an experienced person.",
  },
  "people.self": {
    what: "Changes you can make for yourself.",
    why: "Out of office, handover and swaps shouldn't need the manager.",
    source: "Your duty days and assigned MRs.",
    use: "Every change notifies the manager and is audited.",
  },
  "people.authors": {
    what: "People from other teams who open MRs, and their team.",
    why: "Team views and coaching need each author's team.",
    source: "GitLab group membership mapped in Settings, or set here.",
    use: "Set a team for anyone Unassigned.",
  },
  "people.repos": {
    what: "Repositories MergeDuty watches and their connection.",
    why: "MRs in other repos are not assigned.",
    source: "GitLab project access token per repo; CODEOWNERS read as a file.",
    use: "Admins add a repo in shadow mode first.",
  },
  "owners.rules": {
    what: "Who owns which paths, from CODEOWNERS and from rules set here.",
    why: "Escalations tag these owners.",
    source: "The repo's CODEOWNERS file, read only, plus MergeDuty's own rules. Later rules win.",
    use: "Override a line here; GitLab's file is never changed.",
  },
  "owners.test": {
    what: "Who owns a path and which rule matched.",
    why: "Check before an escalation tags the wrong people.",
    source: "The rules on this page.",
    use: "Type a changed file's path.",
  },
  "settings.rotation": {
    what: "Time zone, morning message time, working days, thresholds, channels.",
    why: "Decides when and how everyone is told.",
    source: "MergeDuty settings.",
    use: "Admins change them; every change is audited and can be undone for 30 seconds.",
  },
  "settings.fields": {
    what: "The fields every MR description must have.",
    why: "Authors get a DM for missing ones; reviewers see the checklist.",
    source: "MergeDuty settings; detected from description headings and the ticket.",
    use: "Keep the list short enough that authors fill it in.",
  },
  "settings.paths": {
    what: "How file paths map to areas and environments.",
    why: "Areas route escalations; prod raises destroy risk.",
    source: "Per-repo rules, previewed against the last 20 MRs.",
    use: "Fix a rule when MRs show no area or environment.",
  },
  "settings.risk": {
    what: "Resource types and addresses rated Critical or High when destroyed.",
    why: "Critical destroys alert at once and need a dependents check.",
    source: "MergeDuty settings, applied to plan artifacts.",
    use: "Add shared infrastructure your team owns.",
  },
  "settings.teams": {
    what: "Which GitLab group means which requesting team.",
    why: "Team views need an author's team.",
    source: "GitLab group membership; People can override per author.",
    use: "Add a group when a new team starts sending MRs.",
  },
  "audit.log": {
    what: "Every change: who, what, when, before and after.",
    why: "Explains why the rotation or a setting changed.",
    source: "MergeDuty's audit records; they can't be edited.",
    use: "Filter by person or kind of change.",
  },
  "templates.list": {
    what: "Every message MergeDuty sends, grouped by when it goes out.",
    why: "The bot should speak rarely, briefly and with a next action.",
    source: "Templates in the repo, plus saved versions here.",
    use: "Pick one to edit; edited ones are marked.",
  },
  "templates.editor": {
    what: "The message text, its fields, buttons and channels.",
    why: "Words can change; facts come only from fields.",
    source: "Field catalogue: each chip shows where its data comes from.",
    use: "Save only when every check passes.",
  },
  "templates.preview": {
    what: "The message rendered with today's demo data.",
    why: "See it as the recipient will.",
    source: "Today's queue, people and a sample MR.",
    use: "Switch to Email to check the plain version.",
  },
  "myduty.assigned": {
    what: "Open MRs with you as reviewer.",
    why: "Your queue, most urgent first.",
    source: "GitLab reviewers set by MergeDuty.",
    use: "Pass one on if you can't review it.",
  },
  "myduty.days": {
    what: "Your next duty days and who you are paired with.",
    why: "Plan around them.",
    source: "Rotation plan.",
    use: "Request a swap if a day doesn't work.",
  },
  "myduty.swaps": {
    what: "Swap requests you sent or received.",
    why: "Nothing changes until the other person accepts.",
    source: "Swap requests in MergeDuty and Slack.",
    use: "Accept or decline here or in Slack.",
  },
  "demo.controls": {
    what: "Simulated clock, MR scenarios, out-of-office and reset.",
    why: "Runs the demo without GitLab or Slack.",
    source: "Sample data; integrations are fakes.",
    use: "Jump to 08:45 to send the morning messages.",
  },
  "demo.chat": {
    what: "What each person receives in Slack and email.",
    why: "Shows the product where people actually use it.",
    source: "Fake Slack and mail fed by the same message templates.",
    use: "Press the buttons: they run the real handlers.",
  },
} satisfies Record<string, HelpEntry>;

export type HelpId = keyof typeof HELP;
