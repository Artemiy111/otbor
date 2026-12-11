# @otbor/runner

The edge worker. It long-polls `RunnerLeaseNext`, executes inference jobs
through ACP, heartbeats while the agent works, and reports one typed
`RunnerExit` with `RunnerComplete`. It is a client of the same `OtborRpcs`
group as the operator CLI and uses the same HTTP NDJSON transport.

## Run

This package is the runner library: it leases jobs and hands browser work to the driver and inference work to a harness. Operators run it through the main CLI:

```sh
otbor runner register --name local --kind inference --account <id> --save
otbor runner run
otbor runner run --once
```

The saved registration lives in `~/.otbor/runner.json` (0600). CLI flags
`--runner`, `--token` and `--api-url` override it; `OTBOR_RUNNER_ID` and
`OTBOR_RUNNER_TOKEN` remain supported as environment fallbacks for automation.

The ACP agent itself is configured by the `@otbor/acp` package:
`OTBOR_ACP_BIN` (default `opencode`), `OTBOR_ACP_CWD` and
`OTBOR_ACP_TIMEOUT_SECONDS`. Agents: `opencode`, `claude` (Claude Code through
`@agentclientprotocol/claude-agent-acp`), and `codex` (through
`@agentclientprotocol/codex-acp` and its bundled Codex app-server). Codex uses
the local Codex login; run `codex login` as the runner user if needed. Its ACP
session starts in read-only mode, with shell, apps, web search and multi-agent
disabled. `CODEX_PATH` can select another Codex binary;
`OTBOR_ACP_AGENTS` (JSON array) overrides or adds agents. An inference job picks
its agent, model and effort with `harness`, `model`, `effort` in the payload, and
the runner reports a catalog of what the harnesses can run every 30 minutes.

### Local models over the OpenAI API (oMLX, LM Studio, llama.cpp, vLLM)

Any server that speaks `/v1/models` and `/v1/chat/completions` is a harness
too, without ACP and without a child process:

```sh
otbor runner model add --id omlx --url http://127.0.0.1:8000/v1 [--api-key ...]
otbor runner model list
otbor runner model remove --id omlx
```

The same list is editable on the web Settings page ("Локальные модели"). It is stored in `~/.otbor/openai.json` (0600, next to `runner.json`; the runner
reads it on every job, so no restart is needed for jobs, and the catalog picks it
up within 30 minutes). Environment variables override the file by id:

```sh
OTBOR_OPENAI_URL=http://127.0.0.1:8000/v1 otbor runner run   # id "local"
```

`OTBOR_OPENAI_ENDPOINTS` is a JSON array of
`{id, url, name?, apiKey?, variant?, timeoutSeconds?}` for several servers.
The catalog lists the server's models (`GET /models`); a job picks it with
`harness: "<id>"` and an explicit `model` (there is no default model). `effort`
is sent as `reasoning_effort`. One non-streaming request per job, no tools; a
leading `<think>…</think>` block is dropped. `OTBOR_OPENAI_TIMEOUT_SECONDS`
(default 300) bounds a request. The API key lives only in that file or the environment, never in Postgres.

## Behaviour

- Inference: decode the job payload as `InferencePayload`, apply `payload.model`
  through `session/set_config_option` when the agent supports it, run one ACP
  prompt, and complete as `prepared` with `{ text, model, usage,
  providerResponse, durationMs }` artifacts. ACP failures and an unavailable
  agent complete as `inference_failed`.
- Heartbeat every 30 seconds while the prompt runs. A `ok: false` answer (or a
  heartbeat transport error) stops the prompt and skips completion: the lease
  may belong to another performer.
- Browser jobs go to a `BrowserDriver` (`driverLayer` in `RunJobOptions`).
  `otbor runner run` provides the Playwright driver when the runner handles
  `browser` jobs; without one the job completes as `blocked`.
  - `prepare` opens `/applicant/vacancy_response?vacancyId=<external id>` in
    the account's persistent Chrome profile (`~/.otbor/hh/accounts/<profile>`,
    the one `otbor hh login` writes), classifies the page and returns the form
    fragment as `prepared` artifacts `{url, html}`, or a typed exit
    (`session_expired`, `captcha`, `already_responded`, `vacancy_archived`,
    `relocation_warning`). The cloud parses the form; prepare never clicks.
  - `submit` re-parses the live form and stops with `form_changed` if its hash
    differs from `expectedFormHash`. It fills answers and the letter, checks the
    lease with a heartbeat right before the click, clicks once, and reports
    evidence `{clicked, url, marker, html}`. It never retries a click. Exits
    before the click carry `clicked: false`; after it, `clicked: true`.
  - `reconcile` and `session` are not implemented and complete as `blocked`.
  - Tests use a local server and a temporary profile; `OTBOR_BROWSER_HEADLESS=0`
    shows the window and `OTBOR_CHROME_PATH` overrides the Chrome binary.

## Known limitations

- The browser driver has no reconcile routine yet, and the relocation warning
  path is untested against real hh markup.
- If the agent rejects the requested model, the runner logs a warning and uses
  the session default; the artifacts record the model that actually answered.
- A payload `jsonSchema` is appended to the prompt as an instruction. The
  harness does not validate the answer against it.
- Results are not cached by job id locally; a re-leased job runs the prompt
  again. The cloud's lease and retry rules still make that safe.

## Captcha recognition

When hh shows a captcha, the browser driver can read it with any harness from
the catalog (a local OpenAI-compatible server, `opencode`, `claude`, `codex`). Pick the
harness and model on the Settings page; they are stored in
`~/.otbor/captcha.json` and read on every captcha, so no restart is needed. The
selected `language` (`en` by default, or `ru`) makes the driver click hh's
language button before reading, without spending an attempt; if the button is
missing, the captcha is solved as shown. The model also gets a language hint:
English when the button was used, Russian when the page stayed as hh showed it. The
picture is sent as an in-memory PNG (data URI for local servers, an ACP `image`
block for agents). After the answer is typed the driver waits 3-5 s, like
a person, and retries up to `maxAttempts`; if hh still shows the captcha the
job exits with `captcha` as before.
