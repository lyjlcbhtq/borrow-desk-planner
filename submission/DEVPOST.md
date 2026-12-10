# Project name

Borrow Desk Planner

## Elevator pitch

A local AI lending desk checks what you need, finds a free item and offers a replacement if someone else takes it first.

## Inspiration

“Can I capture a performance?” sounds like a simple library request until a volunteer reaches for a recorder and the visitor wanted photographs. Even a good recommendation can expire while two people stand at the desk. Those two moments shaped the project. What does an assistant ask before choosing a shelf, and what does it do when the item it offered is gone?

## What it does

Borrow Desk Planner is a working equipment-loan agent for a fictional community media library. A local text classifier interprets the request. When sound and photography are both plausible, the agent asks which outcome the visitor wants. It checks real stored availability across seven items and three departments, then proposes an item and dates.

A second browser tab or the operator's calendar can take an item while the first proposal is open. On confirmation the agent rechecks the item and dates. It can offer another item or a pickup up to three days later while preserving the loan duration. The visitor confirms each changed offer. Saved holds and the corresponding decision record survive a reload.

## How we built it

The model fits 72 original English examples using multinomial naive Bayes. It uses a 160-word vocabulary to recognize sound recording, photography, projection and outside-catalog requests. A low top score, a small gap between the top two scores, or no recognized words triggers a question. Both training and inference run on the device.

JavaScript connects the model to inventory search, date checks, bounded replanning and an IndexedDB transaction that commits the final hold. The same write transaction checks overlap, verifies the request revision and saves the new state. Each model result, tool call and borrower choice appears in the decision record.

The app ships as static HTML, CSS and ES modules. It needs a modern browser and no account, API key or paid inference. Inventory lives in the current browser profile and site origin. [Architecture, setup and test instructions](https://github.com/lyjlcbhtq/borrow-desk-planner#architecture)

## Challenges we ran into

The proposal and the reservation happen at different times. Blindly retrying a stale confirmation could hold a different device without the visitor's consent. The planner puts a replacement back into the review state. A second click authorizes the new offer. It also treats a return date as available for the next borrower, so adjacent loans can touch without overlapping.

## Accomplishments that we're proud of

Two actual Chrome tabs proposed the same recorder, AUD-01. When both confirmed, one received the hold and the other received a new offer for AUD-02. Repeating the stale actions wrote no duplicate. The workflow also passed in a 390-pixel-wide mobile viewport. [Recorded browser checks](https://github.com/lyjlcbhtq/borrow-desk-planner/blob/main/evidence/browser-qa.json)

In ten targeted synthetic workflows, a one-shot version using the same model and stock achieved six intended outcomes. The planner achieved ten. The four differences were one ambiguous photo request, a fully booked projector window and two competing reservations. Neither version wrote an overlapping hold. [Paired case results](https://github.com/lyjlcbhtq/borrow-desk-planner/blob/main/evidence/evaluation.json)

## What we learned

The 16 held-out English requests made a useful distinction visible. The model ranked the intended label first on all 16, yet eight scores were uncertain enough to trigger a question. In the paired workflows, the very same phrase represented two legitimate borrower intentions. Asking the visitor exposed information that ranking alone could not supply. Field accuracy remains unmeasured.

## What's next for Borrow Desk Planner

The next useful test is a consent-based pilot comparing real volunteers' equipment choices with the model's choices and questions. Sharing a calendar across devices would require a server-enforced transaction store with borrower and staff permissions.

## Prior work and AI disclosure

A separate project built December 10 used Sentry and a local SmolLM2 router to study read-only help-desk queries. This December 11 planner carries forward the equipment-lending problem and name. The text model, original corpus, mutable inventory, reservation and recovery logic, UI, evaluation and video were built for this entry during the event window. Its measurements come from this repository. OpenAI Codex autonomously authored the app, synthetic data, test suite, recording script and written materials. The video shows actual Chrome interactions and uses Microsoft Zira for narration. [Earlier tracing project](https://github.com/lyjlcbhtq/borrow-desk)

## Built with

JavaScript, HTML5, CSS3, IndexedDB, multinomial naive Bayes, Node.js, Playwright, Python, FFmpeg, OpenAI Codex.

## Try it out

[Live planner](https://lyjlcbhtq.github.io/borrow-desk-planner/) · [Source and architecture](https://github.com/lyjlcbhtq/borrow-desk-planner) · [Narrated walkthrough with captions](https://lyjlcbhtq.github.io/borrow-desk-planner/watch.html)
