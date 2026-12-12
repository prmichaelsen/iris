# UAT Index — 2026-12-12T20:05:45.043Z

| Count        | Value |
|--------------|-------|
| Pass         | 25 |
| Fail         | 21 |
| Partial      | 5 |
| Not covered  | 22 |
| **Total**    | **73** |

## Results

| ID    | Title                                       | Phone       | Desktop     | Video |
|-------|---------------------------------------------|-------------|-------------|-------|
| 1.1   | Homepage loads                              | PASS        | PASS        | — |
| 1.2   | Demo audio plays                            | PASS        | PASS        | — |
| 1.3   | Demo word tap shows popover                 | SKIP        | SKIP        | — |
| 1.4   | Start talking link reaches /sign-up         | PASS        | PASS        | — |
| 2.1   | Sign-up form renders                        | PASS        | PASS        | — |
| 2.2   | Successful sign-up                          | FAIL        | FAIL        | — |
| 2.3   | Duplicate email rejected                    | PASS        | PASS        | — |
| 2.4   | Email confirmation link                     | PARTIAL     | PARTIAL     | — |
| 2.5   | Terms and Privacy pages load                | PASS        | PASS        | — |
| 3.1   | Sign-in with valid credentials              | PASS        | PASS        | — |
| 3.2   | Wrong password shows error                  | PASS        | PASS        | — |
| 3.3   | Password reset request                      | PARTIAL     | PARTIAL     | — |
| 3.4   | Session persists on reload                  | PASS        | PASS        | — |
| 4.1   | Welcome turn fires on first session         | FAIL        | FAIL        | — |
| 4.2   | Tutorial completes and drills unlock        | FAIL        | FAIL        | — |
| 4.3   | Tutorial adapted for non-beginners          | FAIL        | FAIL        | — |
| 5.1   | Microphone permission gate                  | PASS        | PASS        | — |
| 5.2   | Hold-to-talk sends audio                    | FAIL        | FAIL        | — |
| 5.3   | Iris audio plays back                       | PASS        | PASS        | — |
| 5.4   | Translate-swap English toggle               | FAIL        | FAIL        | — |
| 6.1   | Enter live mode                             | FAIL        | FAIL        | — |
| 6.2   | Exit live mode                              | FAIL        | FAIL        | — |
| 6.3   | Credit block prevents live when balance lo… | PASS        | PASS        | — |
| 7.1   | Word hover shows popover                    | SKIP        | SKIP        | — |
| 7.2   | Add word to study list                      | SKIP        | SKIP        | — |
| 7.3   | Lesson card appears in chat                 | FAIL        | FAIL        | — |
| 7.4   | XP award shown after activity               | FAIL        | PASS        | — |
| 7.5   | Level-up overlay appears on level gain      | PASS        | PASS        | — |
| 8.1   | Flashcard matching                          | PASS        | FAIL        | — |
| 8.2   | Gender pick flashcard                       | FAIL        | FAIL        | — |
| 8.3   | Fill-in-the-blank                           | FAIL        | FAIL        | — |
| 8.4   | Definition drill text mode                  | PASS        | PASS        | — |
| 8.5   | Definition drill listen mode                | PASS        | PASS        | — |
| 8.6   | Freeform flashcard                          | PASS        | PASS        | — |
| 8.7   | Conjugation drill                           | FAIL        | PASS        | — |
| 8.8   | Generated quiz                              | PASS        | FAIL        | — |
| 8.9   | Race mode                                   | FAIL        | FAIL        | — |
| 8.10  | Practice from Progress Words tab            | PASS        | PASS        | — |
| 8.11  | Activity cancel and escape                  | FAIL        | PASS        | — |
| 9.1   | List available quests                       | FAIL        | FAIL        | — |
| 9.2   | Activate Karl quest                         | PASS        | PASS        | — |
| 9.3   | Quest failure does not crash                | PASS        | PASS        | — |
| 9.4   | Pen pal unlock after quest                  | SKIP        | SKIP        | — |
| 10.1  | Progress page opens                         | FAIL        | FAIL        | — |
| 10.2  | Overview tab shows stats                    | PASS        | PASS        | — |
| 10.3  | Words tab pill filters                      | SKIP        | SKIP        | — |
| 10.4  | Words tab practice due words                | PASS        | PASS        | — |
| 10.5  | Lessons tab chapter list                    | SKIP        | SKIP        | — |
| 10.6  | World tab quest map                         | SKIP        | SKIP        | — |
| 10.7  | Back navigation from Progress               | PASS        | PASS        | — |
| 11.1  | Letters page opens                          | SKIP        | SKIP        | — |
| 11.2  | Read a letter                               | SKIP        | SKIP        | — |
| 11.3  | Reply to a letter                           | SKIP        | SKIP        | — |
| 12.1  | Memories page opens                         | SKIP        | SKIP        | — |
| 12.2  | Memory created via conversation             | PASS        | PASS        | — |
| 12.3  | Memory detail view                          | SKIP        | SKIP        | — |
| 12.4  | Memory referenced in conversation           | PASS        | FAIL        | — |
| 13.1  | Billing overlay opens                       | SKIP        | SKIP        | — |
| 13.2  | Pack top-up opens Stripe checkout           | SKIP        | SKIP        | — |
| 13.3  | Custom amount opens Stripe                  | SKIP        | SKIP        | — |
| 13.4  | Custom amount validation                    | SKIP        | SKIP        | — |
| 13.5  | Recent activity list                        | PARTIAL     | PARTIAL     | — |
| 13.6  | Filter recent activity                      | SKIP        | SKIP        | — |
| 13.7  | Credit balance shown                        | SKIP        | SKIP        | — |
| 14.1  | Help page opens with activities             | SKIP        | SKIP        | — |
| 14.2  | Help Start triggers activity in chat        | SKIP        | SKIP        | — |
| 14.3  | Feedback form submits                       | SKIP        | SKIP        | — |
| 14.4  | Report a problem submits                    | SKIP        | SKIP        | — |
| 15.1  | Sign out                                    | FAIL        | FAIL        | — |
| 15.2  | Sign-up confirmation email format           | PARTIAL     | PARTIAL     | — |
| 15.3  | Password reset email format                 | PARTIAL     | PARTIAL     | — |
| 15.4  | No network shows error                      | PASS        | PASS        | — |
| 15.5  | Mobile form inputs no autozoom (font-size … | PASS        | PASS        | — |

## Failures

### 2.2 — Successful sign-up


### 4.1 — Welcome turn fires on first session


### 4.2 — Tutorial completes and drills unlock


### 4.3 — Tutorial adapted for non-beginners


### 5.2 — Hold-to-talk sends audio


### 5.4 — Translate-swap English toggle


### 6.1 — Enter live mode


### 6.2 — Exit live mode


### 7.3 — Lesson card appears in chat


### 7.4 — XP award shown after activity


### 8.1 — Flashcard matching


### 8.2 — Gender pick flashcard


### 8.3 — Fill-in-the-blank


### 8.7 — Conjugation drill


### 8.8 — Generated quiz


### 8.9 — Race mode


### 8.11 — Activity cancel and escape


### 9.1 — List available quests


### 10.1 — Progress page opens


### 12.4 — Memory referenced in conversation


### 15.1 — Sign out


## Partial items (manual verification required)

- **2.4** Email confirmation link
- **3.3** Password reset request
- **13.5** Recent activity list
- **15.2** Sign-up confirmation email format
- **15.3** Password reset email format
