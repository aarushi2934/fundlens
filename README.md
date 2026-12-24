# FundLens

**Open it:** https://aarushi2934.github.io/fundlens/

A research desk for Indian mutual funds. It checks whether a fund's record can be trusted before it shows a single return.

**Call prep.** Paste what a client holds, as messily as they sent it. FundLens matches the funds, runs the numbers and gives a one-page brief: what to raise first, what is going well, what they may ask, and the fact behind every line.

## Choices and trade-offs

- **The AI chooses, it never states.** It picks what matters most across a client's funds and predicts their questions. Every statement and number on screen is a fact computed in code or written by hand. An earlier version let the AI reword facts and checked the numbers, but testing showed "behind" could become "ahead" and still pass.
- **Both sides, held to the same cut-offs.** A fund house's strength is shown with the concern it answers, and a question about conduct is never answered with returns.
- **A red flag cannot be left out.** If the AI skips one, the page puts it back.
- **It works without the AI.** The same brief is written from fixed rules, so a spent quota never blocks a call.
- **Pasted holdings stay in the browser.** Only facts about the funds are sent, never the text or amounts.
- **Research carries its date.** Each statement shows its source and when it was last checked, or says it is only our reading.
- **Regular plans use their own prices.** Write "Reg" after a fund and the figures are what that client earned.
- **Prices are saved on the site, not fetched live.** Up to a day old, but the page still opens on an office network that blocks the data feed.
- **It asks instead of guessing.** A fund is matched only when every telling word fits. "Some axis fund" gets a list to choose from.
- **Talking points, never buy or sell advice.**

## How it runs

| Folder | What it does |
|---|---|
| `site/` | The page, served by GitHub Pages |
| `scripts/nightly.mjs` | Runs each night on GitHub Actions: saves the fund list and prices, rechecks the researched funds, logs what changed, ranks each category |
| `worker/` | The AI writer, on Cloudflare Workers AI |
| `test/` | `node --test` |

The nightly script reads its maths straight out of `site/index.html`, so the page and the job cannot disagree.

NAV data is AMFI's, through [mfapi.in](https://www.mfapi.in). Built by Aarushi Sharma, with Claude.
