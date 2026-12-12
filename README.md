# Borrow Desk Planner

A visitor says, “I need to capture a performance.” A recorder and a camera are both reasonable. Borrow Desk Planner asks which outcome the visitor wants, looks for an item and dates, and checks stock again when the visitor confirms.

The browser runs the language model, the planning loop and a persistent calendar. The catalog contains seven fictional items in three departments. A hold actually updates the calendar for the current browser profile and origin. Other tabs on the same origin see that change. A separate browser or device has its own library.

[Open the planner](https://lyjlcbhtq.github.io/borrow-desk-planner/) · [Watch the narrated walkthrough](https://lyjlcbhtq.github.io/borrow-desk-planner/watch.html)

![The decision record shows an unavailable recorder and a replacement interview kit.](./media/planner-recovery.png)

## Reproduce the conflict

Use a fresh browser storage context for the opening schedule. A session remembers its active request.

1. Open the planner. The first request asks to capture a performance from January 12 to January 14, 2027. Choose **Record sound**. The offer is **AUD-01 · Reed field recorder**.
2. Open **Desk calendar**. Its equipment and dates match the current proposal. Click **Record desk loan**. That independent desk operation now occupies AUD-01.
3. Click **Confirm library hold** on the original proposal. The hold attempt checks the calendar again, sees the conflict, and offers **AUD-02 · Ash interview pair** for the original dates.
4. Confirm the replacement and reload. The hold persists. **Release this hold** removes it. The calendar also lets you open a previous planner hold or return a manually recorded desk loan.

To try a date conflict, choose **A film screening** in the example selector and click **Start request**. Both projectors are out January 12–14. The Beacon can go out January 15–17. The later dates require a separate confirmation.

## Architecture

| Component | How the application uses it |
| --- | --- |
| Original training data and model | A multinomial naive Bayes classifier fits 72 original English examples across sound recording, still photography, projection and outside-catalog requests. It uses 160 observed words, equal priors, add-one smoothing and a softmax over the four log-scores. Fitting and inference run in JavaScript on the device. |
| Confidence and clarification | A top score below 0.72, a lead under 0.34, or no recognized words triggers one clarification. An explicit answer binds the department to search. The interface shows the first two model scores and the decision record. |
| Planning and tools | The planner reads the selected shelf, checks all candidates against real stored loans, and offers the first available item in catalog-ID order. When exact dates fail, it tests the next three pickup days and preserves the requested duration. |
| Memory and confirmations | IndexedDB stores items, loans and versioned request state. A single read-write transaction checks the latest item, overlapping loans and revision before persisting the hold and updated plan. Stale button presses return the current revision. An occupied or missing item triggers a replacement proposal and another confirmation. Three successive conflicts return control to the visitor. |
| Decision record | Each executed model, borrower or tool step appends its label and observable result to the request. The list includes failed rechecks as well as completed operations. |

The source separates the training examples, classifier, calendar fixtures, state transitions, IndexedDB adapter and interface. [Training corpus](./corpus.mjs) · [Classifier](./model.mjs) · [Catalog](./inventory.mjs) · [Planner](./planner.mjs) · [Transactions](./store.mjs) · [Interface](./app.mjs)

## Run locally

Serve the repository root over localhost and open http://localhost:8000/ in a modern browser.

~~~sh
python -m http.server 8000 --bind 127.0.0.1
~~~

The application has zero package dependencies and uses no API keys, model-provider endpoints or tracking. Its six browser modules, HTML and CSS can be served as static assets. Requests and loan data stay in the browser’s IndexedDB. The current tab’s session storage remembers its active request.

## Reproduce the evaluation

Use Node.js 22 or later. Node's built-in test runner and standard library are sufficient.

~~~sh
node --test tests/planner.test.mjs
node evaluate.mjs
node evaluate.mjs --write
~~~

Both strategies get the same trained model, initial stock, dates and scripted competing loans. The one-shot baseline takes the top predicted department, looks only at the requested dates, and stops if its proposed item changes. The planner may clarify, search later dates and propose a replacement. A scripted borrower explicitly responds when asked and confirms each proposal. A held item must match the intended department and allowed date window. A correct handoff or sold-out result also counts when the scenario specifies it.

| Targeted synthetic cases | One-shot | Planner |
| --- | ---: | ---: |
| Requests meeting their specified outcome | 6 / 10 | 10 / 10 |
| Overlapping holds written | 0 | 0 |

The baseline missed the later screening, the performance request intended for still photography and two competing-loan scenarios. Both strategies passed the exact sound and still-camera requests, the performance request intended for sound, an outside-catalog request, a fully booked shelf and a return-day turnaround. The same ambiguous wording appears twice because the two borrowers intend different things. [Case results and tool calls](./evidence/evaluation.json) · [Evaluation inputs and scoring](./evaluate.mjs)

Across 16 separately authored English paraphrases excluded from training, the model's top label matched the intended label in 16 cases. It cleared both confidence thresholds in eight and asked for clarification on eight. These small, authored scenarios exercise specific behaviors. Field performance and multilingual requests remain unmeasured.

The logic tests cover fitting, abstention, date validation, half-open overlap, edited requests, catalog substitutions, bounded recovery and idempotent state transitions. An additional run in two Chrome tabs sent competing confirmations for AUD-01. One tab held it, the other proposed AUD-02, and retries wrote no duplicate. The 390-pixel mobile run also completed a hold. The optional browser test needs Python, Playwright and Chrome. [Browser results](./evidence/browser-qa.json) · [Browser checks](./tests/browser_qa.py)

~~~sh
python -m pip install playwright
python tests/browser_qa.py
~~~

## Scope and provenance

All new planner code, training and evaluation phrases, catalog records, interface and demonstration assets were authored during the December 2026 event window. OpenAI Codex autonomously authored the implementation, case data, tests, capture tooling and written materials. The runtime classifier learns from the included corpus. There are no third-party model weights. All stock records, loans and borrower prompts are fictional. The recording uses real Chrome interactions, Playwright, FFmpeg and English narration from Windows' Microsoft Zira voice.

A separate December 10 **Borrow Desk** project used a local SmolLM2 router and Sentry to study a read-only query over a different catalog. This December 11 planner shares the lending problem and name. Its four-class classifier, original corpus, editable calendar, transaction layer, confirmation workflow and measurements were created for this build. The comparison above is between two modes of this repository. [Earlier tracing project](https://github.com/lyjlcbhtq/borrow-desk)

The equipment model covers one item and one date-only window per request, up to 31 days. Return dates are exclusive. Inventory is shared only within one browser origin/profile. Clearing browser site data erases the demonstration calendar. A networked deployment would need a server-managed inventory store and access controls.
