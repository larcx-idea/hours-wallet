# Contributing to Hours Wallet

The most useful contribution is **your state's rules, with a source**. Legal aid offices, navigator programs and advocates know these details first. A pull request that adds or corrects one state file helps everyone in that state.

## Add or update a state

1. Copy `rules/states/NE.json` (a complete example) to `rules/states/XX.json`, using the two-letter state code.
2. Add it to `rules/index.json`.
3. Add it to the `ASSETS` list in `sw.js` (so it works offline), and bump `VERSION` there.
4. Fill in what your state has decided. Leave out anything you cannot source: the federal baseline in `rules/federal.json` then applies.
5. Run `node scripts/validate-rules.mjs` and `npm test`.

### What a state file can set

| Key | Meaning | Federal default |
| --- | --- | --- |
| `overrides.start_date` | When the state starts checking (`YYYY-MM-DD`). The Months tab adds a note when highlighted months fall before it. | `2027-01-01` |
| `overrides.application_lookback` | `{ "months": 1-3, "consecutive": true }`: months checked before the application month | state picks 1 to 3 (app assumes 3) |
| `overrides.renewal_review` | `{ "months_required": N, "window_months": W }`: N months needed out of the W months before renewal | at least 1 (app asks people to document every month) |
| `overrides.renewal_every_months` | Renewal frequency | 6 |
| `overrides.check_every_months` | If the state checks more often than at renewal. Shown as a reminder on the Months tab; each check is not modeled. | none |
| `hardship_options.<id>` | `adopted`, `not_adopted` or `unknown` for `inpatient`, `disaster_county`, `unemployment_county`, `medical_travel`. Only `adopted` lets a month the person marks with that option count as covered on the Months tab; `unknown` shows it as "Marked, not confirmed" | `unknown` |
| `rule_notes.<rule id>` | A state-specific note shown under a federal exemption | none |
| `income_note` | A note about how the state counts income | none |
| `extra_rules` | Additional state exemptions, same format as federal rules | none |

Every override, hardship choice and note must have:

- `source`: a key in the file's `sources`, where each source has a `title`, an `https` `url` and an `accessed` date
- `as_of`: the date the information was true (`YYYY-MM-DD`)
- `verified`: `true` only if you read it on an official page yourself; otherwise `false`. The app shows a "needs review" tag wherever it displays that value: next to an extra rule, a state note under a rule (`rule_notes`, `hardship_options`), the `income_note`, and the review-window note on the Months tab (`application_lookback`, `renewal_review`). Values the app does not display as text, such as `start_date`, carry no tag, so explain any assumption in the `note`.
- `note` (where present): `{ "en": "...", "es": "..." }`

The validator also enforces the federal floors: application look-back of 1 to 3 months, a cure period of at least 30 days, and no start date after December 31, 2028.

Set `status` to `verified` only when every value is checked against official pages and marked `verified: true`; use `partial` when some values are assumptions, and `unverified` when none could be checked.

## Translations

Spanish text was written with AI help. Corrections from native speakers are very welcome: interface text is in `js/i18n.js`, letter templates in `js/templates.js`, and rule text in `rules/*.json`. New languages need a font that covers them; the PDF currently uses the standard Helvetica font, which covers English and Spanish.

## Code

No build step and no dependencies. Plain ES modules in `js/`, served as static files.

```sh
node scripts/serve.mjs        # http://localhost:8080/  (?demo=1 for sample data)
npm test                      # unit tests + headless Chrome self-test if Chrome is installed
```

Keep the privacy promise: no network requests, no analytics, no accounts. The tests check that the page never contacts another host.
