# Hours Wallet

**A private, on-device log for the Medicaid work requirement.** It turns messy gig, shift, volunteer and school hours into a month-by-month proof packet, and it screens for exemptions under the rules of your state. English and Spanish. No account, no server, works offline.

> **Not legal advice.** Hours Wallet helps people organize their own records. It cannot say for sure what a state will decide, and the packet is not an official form. Check your state's notices, and ask a navigator or legal aid office when in doubt.

![Months view in demo mode: Indiana selected, a renewal countdown, a 30-day notice timer, and the six months the state will check with three of them covered](docs/screenshot.png)

## The problem, and who this is for

From January 1, 2027, adults 19 to 64 covered through Medicaid expansion must show **80 hours a month** of work, community service, a work program or school, **or $580 of monthly income** (80 × the $7.25 federal minimum wage), unless they are exempt. Renewals for this group move to **every 6 months**. When a state cannot verify someone, it sends a notice, and the person has **30 days** to show they comply ([Public Law 119-21, sec. 71119 and 71107](https://www.govinfo.gov/content/pkg/PLAW-119publ21/html/PLAW-119publ21.htm)).

Some states start sooner. [Nebraska started on May 1, 2026](https://dhhs.ne.gov/Pages/WorkRequirements.aspx). [Indiana checks every three months and renews every six](https://www.in.gov/fssa/hip/hip-work-requirements/info-for-hip-members). CBO projected that the requirement will add **4.8 million** people to the uninsured by 2034, and when Arkansas ran a similar rule in 2018, about **18,000 people lost coverage** ([KFF, July 2025](https://www.kff.org/medicaid/issue-brief/a-closer-look-at-the-work-requirement-provisions-in-the-2025-federal-budget-reconciliation-law/)). Much of that risk is paperwork, not unwillingness to work.

State payroll matching sees W-2 wages. It often misses:

- **gig and self-employment income**: delivery, rideshare, cleaning, freelance
- **mixed months**: a few shifts, some deliveries and a Saturday at the food pantry
- **volunteer hours and school**
- **exemptions that need a letter**: caregivers of a child 13 or younger, medically frail people, pregnancy and postpartum

Hours Wallet is for **the enrollee** with that kind of month, and for **the navigator, health center enrollment worker or legal aid advocate** sitting next to them.

## What it does

1. **Exemption screener.** 24 plain-language questions, driven by [`rules/federal.json`](rules/federal.json) plus a state file. Every rule cites the statute section, has an "as of" date and links its source. "Not sure" answers are flagged as worth checking, not ignored, and an age outside 0 to 120 counts as not answered rather than as "under 19" or "65 or older". Seeded states: **NE, IN, IA, ID, GA** (checked against each state's official page on 2026-11-27; IN and IA are marked *partial* because the length of their renewal review window is an assumption, tagged "needs review" in the app) and **MT, AR** (marked unverified; the federal minimum is shown until someone adds a source).
2. **Monthly ledger** that mixes sources: paid jobs (hours + gross pay), gig work (earnings, expenses, optional hours), volunteer hours with the supervisor's contact, school or training (with a "half-time or more" switch), and work programs. Each entry can carry photos of pay stubs or screenshots. Photos are shrunk to JPEG on the device.
3. **A live meter for each month** with two paths, **80 hours OR $580**, so a gig worker sees at a glance that they may already pass on income. It highlights **the months your state will look at** (from your renewal or application date and your state's look-back rule), counts down to the **renewal**, and runs a **30-day timer** once you enter the date a notice arrived.
4. **One-click proof packet PDF** in English, Spanish, or both: a cover summary, a table for each month, every attached photo, and fill-in letters: a clinician statement (medically frail, pregnancy, treatment), caregiver attestation, employer hours letter, gig work statement, volunteer supervisor letter and school enrollment letter. The letters are prefilled from the log (for example, one volunteer letter per organization with its hours, and the school's name on the enrollment letter). Someone who is exempt and has nothing to log can still make a packet with just the letters they need.
5. **Navigator mode**: a QR code to the app (generated on the device), a printable blank hours log with that QR code and your organization's name, and a 10-minute session checklist.

Data stays in the browser (IndexedDB). There is a backup/restore file and a "delete everything" button on the Months tab, which appears as soon as anything is saved (entries, photos, screener answers, a name or dates). Restoring checks the whole backup file first and asks before it replaces anything, so a damaged file cannot wipe the log. A Content-Security-Policy stops the page from contacting any other server, and the tests check that it never does.

## 60-second quickstart

**Online** (once published): <https://larcx-idea.github.io/hours-wallet/?demo=1>

**Locally** (Node 22, no install step):

```sh
git clone https://github.com/larcx-idea/hours-wallet.git
cd hours-wallet
node scripts/serve.mjs
# Hours Wallet running at http://localhost:8080/
```

Open **http://localhost:8080/?demo=1**. Demo mode loads a sample person (a cashier who also does food delivery and volunteers) into a separate database, so it never mixes with real data. The demo's dates are set relative to today, and it is rebuilt each day, so the month names you see depend on the date. Then:

1. **Months**: Indiana is selected. The six months before the renewal date are highlighted, 3 of those 6 are covered (Indiana asks for 3), the renewal is 34 days away, and the notice timer shows 21 days left.
2. **Exemptions**: change an answer and watch the result and the suggested letters update.
3. **Packet**: the demo's packet language is set to **Both**, so **Create PDF** gives a bilingual (English and Spanish) packet with photos and letters. For your own log, the packet starts in the app's language; pick **Both** to get both.
4. **Navigator**: print a blank log with a QR code.

Any static server works too (`python3 -m http.server 8080`). Opening `index.html` straight from disk does not, because browsers block module scripts and JSON on `file://`.

## Examples

How a month is counted (federal thresholds):

| Month's records | Hours | Income counted | Result |
| --- | --- | --- | --- |
| 3 paid shifts (48 h, $600) + 6 h volunteering | 54 | $600 | **Met by income** |
| 26 h shifts ($325) + delivery app ($410 earned, $95 mileage, 31 h) + 8 h volunteering | 65 | $640 | **Met by income** |
| 15 h shift ($187.50) + delivery ($160 − $40, 12 h) + 10 h volunteering | 37 | $307.50 | Not met: 43 more hours **or** $272.50 more income |
| Enrolled half-time at a community college | 0 | $0 | **Met by school** |
| In the hospital, marked as a hardship month | 0 | $0 | **Exempt or hardship** where the state's file says it offers this option (Idaho, Georgia); otherwise **Marked, not confirmed**, and the month is not counted |

Screener examples (federal baseline):

- Age 31, parent of a 10-year-old → **likely exempt**, with the caregiver attestation suggested.
- Age 45, "not sure" about a serious medical condition → **worth checking**, with the clinician statement suggested.
- Age 22, enrolled half-time → **meets the rule through school**, with the enrollment letter suggested.
- Age 40, hospital stay, Idaho selected → **hardship your state offers**. With the federal baseline only, it shows as **worth checking**, because hardship exceptions are a state option.

There is also a self-test you can open in any browser: `http://localhost:8080/?selftest=1`.

## Tests

```sh
npm test                          # node --test "tests/*.test.mjs"
node scripts/validate-rules.mjs   # every rule has a source, citation, as-of date, EN + ES
```

There are 89 unit tests (date math, the month meter, look-back windows, the cure timer, which marked months count, the screener's three-valued logic and answer checks, the rule-file validator, PDF structure and xref offsets, letters-only packets, the QR encoder against ISO reference values, backup round-trips and damaged-backup rejection, input limits including negative numbers, the shared-web-address check, translation parity) and 8 **headless Chrome checks**:

- The first opens the real app and runs its built-in self-test: demo data, IndexedDB, every tab, packet and blank-log PDFs, QR decoding, backup, and the Spanish UI.
- The second walks a new user through the app: log a gig entry, upload a photo, answer the screener, build the packet, reload, and delete.
- The third checks the demo view, that the demo is rebuilt on a new day, and that no tab label is cut off on a 360px phone screen.
- The fourth is an exempt parent with nothing logged making a letters-only packet.
- The fifth restores a damaged backup (nothing changes), cancels a good restore (nothing changes), then confirms it.
- The sixth tries a $1e308 pay typo, a 1900 date, an age of -5 and a photo the browser cannot open, and checks that nothing bad is saved.
- The seventh opens the demo, checks that **Create PDF** gives an English and Spanish packet, marks three Indiana months as "high-unemployment county" and checks they are not counted, then checks the federal-baseline wording.
- The eighth answers only the screener (a tribal exemption, which has no letter), checks there is no dead-end packet button, deletes everything (answers and name included), and checks that a negative pay or hours number is refused.

Each check fails if the page requests anything from another host or logs a console error. CI sets `REQUIRE_BROWSER=1`, so the browser checks cannot be skipped there.

## Limitations (please read)

- **Not legal advice, and not accepted proof.** The packet organizes records so they are ready when a state asks. States may accept documents only through their own portal or forms. Use the state's own forms when it has them (many do for medical frailty).
- **The rules are still moving.** CMS's interim final rule (due June 1, 2026) was not reviewed for this version; it, state plan amendments and lawsuits may change details, for example how gig income is counted or who counts as medically frail. Every rule carries an "as of" date. Montana and Arkansas are **not verified yet** (Arkansas's official page blocks automated checks, and the Montana source is the agency's home page). The length of Iowa's and Indiana's renewal review windows is an assumption, marked `verified: false` and shown as "needs review". For Indiana, the app highlights only the 6 months before renewal; an example on Indiana's own page describes a longer, 12-month look-back, so the app's window is the stricter of the two.
- **Months you mark as exempt or hardship** count as covered only for a federal exemption (for example pregnancy) or a hardship option your state's file says it has adopted. A hardship option the app does not know your state offers, or "Other reason", shows as "Marked, not confirmed" and does not count toward the months your state looks at. Marking a month is your own statement; keep proof of why.
- **Months before a state's start date** are still highlighted, with a note, because at least one state (Indiana) counts them. Your state may not.
- **A state's "checks every N months" schedule** (Indiana: every 3 months) is shown as a reminder only; the app does not model each check.
- **Gig income is counted after the expenses you enter.** This is deliberately conservative: a state may count gross receipts, or may want hours instead. Whether a state will convert gig earnings into hours is not settled; the app shows hours and income separately and never mixes the two tests.
- **The exemption screener is a first pass.** It does not decide eligibility, and it cannot know which Medicaid group someone is in.
- **The 30-day timer counts the day the notice arrived as day 1** (the earliest reading of the law). If the notice gives a different date, use the earlier one.
- **The federal $580 threshold** uses the federal minimum wage, as the statute says, not state minimum wages.
- **Data lives in one browser on one device.** Clearing site data deletes it, so download a backup file. There is no sync.
- **Shared web address.** Browsers keep saved data per web address (origin), not per folder. The published copy lives at `larcx-idea.github.io`, the same origin as other larcx-idea GitHub Pages projects, so a page published there could in principle read Hours Wallet's saved data on that device. The app says so itself (on the Months and Navigator tabs) whenever it runs in a folder of a shared host. Health centers or legal aid groups that run Hours Wallet for clients should host their own copy on its own domain or subdomain (change the links in `js/config.js`).
- **Photos.** Some phone photos (HEIC) do not open in every browser. The app then says which photo failed and saves nothing; use a screenshot, or a JPEG or PNG, instead.
- **Input limits.** One entry can hold up to 744 hours and $1,000,000, with a date from 2000 to 2099. Anything outside that, or any negative number, is treated as a typo and not saved.
- **The PDF uses the built-in Helvetica font**, so names in scripts other than Latin (for example Chinese or Arabic) print as `?`.
- The Spanish text was written with AI help and has not yet been reviewed by a professional translator.

## Feedback wanted

If you are an enrollee, a navigator, health center staff, or work in legal aid: **please [open an issue](https://github.com/larcx-idea/hours-wallet/issues/new?template=use-case.md) describing your use case**: your state, what you need to prove, and what is missing or wrong. If you know your state's rules, the most valuable contribution is a pull request to `rules/states/` with a source. See [CONTRIBUTING.md](CONTRIBUTING.md). Organizations that want to link to it, co-brand it or translate it: an issue is the best way to reach us. Please do not post anyone's personal or health information.

## About

Built with AI agents (Claude Code) as part of the larcx-idea open-source factory. Reviewed by an independent agent before release; please report anything wrong.

MIT licensed. See [LICENSE](LICENSE).
