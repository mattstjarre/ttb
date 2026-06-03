# Requirements — derived from the project brief

This is the functional spec read directly out of the discovery notes (Sarah Chen,
Marcus Williams, Dave Morrison, Jenny Park) and the TTB label-requirements section of the
brief. It is the basis the app is built against; `approach.md` covers how each is implemented.

## The operation the brief describes

> *"An agent pulls up an application, looks at the label artwork, and checks that what's on the
> label matches what's in the application. Brand name matches? ABV is correct? Government warning
> is there?"* — Sarah Chen

So: **take an application (its label artwork + the values the applicant claimed) → confirm the
label matches the claim and meets TTB labeling rules → return a clear per-item verdict an agent
can act on.** The unit of work is an *application*, not a loose image.

## Intended users

**TTB compliance agents** — the internal reviewers (Dave, Jenny). Not applicants, not the public.
Mixed tech comfort ("half our team is over 50"). The tool is an agent-productivity aid that removes
the routine matching that "drowns" them, not a public submission portal.

## Functional requirements

| # | Requirement | Source |
|---|---|---|
| F1 | Extract the label's printed fields from the artwork | required-elements list + sample label |
| F2 | Match label vs. application — at minimum brand name, alcohol content, government-warning presence | Sarah; Jenny's checklist |
| F3 | Apply judgment in matching — treat obviously-equivalent values (case/punctuation) as a match | Dave (STONE'S THROW vs Stone's Throw) |
| F4 | Verify the warning verbatim — exact wording, `GOVERNMENT WARNING:` in ALL CAPS and bold | Jenny |
| F5 | Catch warning evasions — title case, reworded, smaller/buried/tiny text | Jenny |
| F6 | Confirm required elements present, by beverage type (beer/wine/spirits); ABV exceptions for some wine/beer; country of origin for imports | TTB requirements section |
| F7 | Batch processing — handle 200–300 labels submitted at once | Sarah |

Required elements (F6): brand name · class/type designation · alcohol content · net contents ·
bottler name & address · country of origin (imports) · Government Health Warning.

### Implied (needed for the above to be useful)
- A **clear per-item verdict** framed for the agent's approve/return decision — not just a score.
- **Beverage-type awareness** (rules vary by type).
- **Unreadable-image handling** — say "couldn't read it" rather than fail silently or fabricate
  (Jenny: agents reject and ask for a better image today).

### Stretch (brief flags as maybe-out-of-scope)
- F8 — tolerate imperfect images (angle, lighting, glare). *"maybe out of scope for a prototype —
  but it would be amazing…"* — Jenny.

## Non-functional constraints (shape the design)

- **~5-second response** — hard usability gate. *"If we can't get results back in about 5 seconds,
  nobody's going to use it."*
- **Dead-simple UX** — *"something my mother could figure out… clean, obvious, no hunting for buttons."*
- **Standalone, no COLA integration** — Marcus.
- **Store nothing sensitive** (prototype).
- **Firewall/outbound-aware** — their network blocks outbound to many domains; the prior vendor's
  ML endpoints were blocked. Favors keeping inference off arbitrary third-party endpoints.
- **Any language/framework** — explicitly open.

## Explicitly out of scope (per the brief)

- COLA integration ("we're not looking to integrate with COLA directly").
- Production security / PII / retention beyond "don't do anything crazy."
- Authentication / accounts — not mentioned; the only access requirement is "a working prototype we
  can access and test." (The deployed prototype adds light access control purely to bound cost on a
  personal cloud account — not a brief requirement.)

## The one thing the brief leaves to us

The brief treats the **application data as a given input** (the agent already has it open) and never
says the agent re-keys it. The *input mechanism* is therefore ours to design. This app models the
unit as an **application** — claimed fields + label artwork bundled together (see the selectable
sample applications) — rather than making the agent hand-type values, which is the faithful reading
given there is no COLA feed to pull from.
