---
title: AI Assistant, Embeddings & Mail
description: Configure OpenAI-compatible LLMs for Ask AI, semantic file search embeddings, and transactional SMTP email.
---

FynnCloud's **AI Assistant**, **Semantic File Search (Embeddings)**, and **Transactional Email (SMTP)** can all be configured live in **Administration → Settings** (with secrets stored encrypted at rest) or locked declaratively via environment variables and `<KEY>_FILE` secret files.

For audio/video calling and push notifications, see [Audio & Video Calls (LiveKit)](/admin/configuration/livekit-rtc/) and [Push Notifications & PushRelay](/admin/configuration/push-relay/).

---

## AI Assistant (`Ask AI`)

The AI Assistant works with any OpenAI-compatible chat completions provider—including OpenAI, OpenRouter, Mistral, Azure OpenAI, **Ollama**, **vLLM**, and **llama.cpp**.

### Environment Variables

| Environment Variable | Aliases | Required | Default | Description |
| :--- | :--- | :---: | :--- | :--- |
| `AI_ENABLED` | — | Optional | `true` *(Compose: `false`)* | Enable or disable the Ask AI assistant. |
| `AI_API_URL` | `AI_URL`, `OPENAI_BASE_URL` | **Required** | `https://api.openai.com/v1/chat/completions` | OpenAI-compatible chat completions URL. |
| `AI_API_KEY` | `OPENAI_API_KEY` | Conditional | `""` | Bearer API key *(secret)*. **Required** for cloud providers like OpenAI; optional for unauthenticated local models (Ollama/vLLM). |
| `AI_MODEL` | — | Optional | `"gpt-4o-mini"` | Model name sent to the provider. |
| `AI_MAX_TOOL_ITERATIONS` | — | Optional | `12` | Maximum tool-calling steps per user prompt (`1`–`50`). |
| `RATE_LIMIT_AI` | `AI_RATE_LIMIT` | Optional | `20` | Requests per minute per user (`1`–`1000`). |

### Minimal AI Assistant Example

```dotenv
# Required
AI_ENABLED=true
AI_API_URL=https://api.openai.com/v1/chat/completions
AI_API_KEY=sk-... # omit for unauthenticated local Ollama/vLLM

# Optional
AI_MODEL=gpt-4o-mini
RATE_LIMIT_AI=20
```

Click **Test Connection** in **Administration → Settings → AI** to verify reachability, authentication, and latency.

---

## Semantic File Search (Vector Embeddings)

When running on PostgreSQL with the `pgvector` extension (the default in AIO, Docker Compose, and Kubernetes), FynnCloud automatically indexes uploaded documents and images in the background so users can search by meaning in `⌘K` search.

### Environment Variables

| Environment Variable | Aliases | Required | Default | Description |
| :--- | :--- | :---: | :--- | :--- |
| `AI_EMBEDDING_ENABLED` | `EMBEDDING_ENABLED` | Optional | `true` | Enable background indexing and semantic search. |
| `AI_EMBEDDING_URL` | `EMBEDDING_URL` | **Required** | `"http://localhost:8000"` | Base URL of your OpenAI-compatible embeddings service (FynnCloud appends `/v1/embeddings` automatically if not included). |
| `AI_EMBEDDING_API_KEY` | `EMBEDDING_API_KEY` | Optional | `""` | Bearer API key *(secret)* if your embedding service requires authentication. |
| `AI_EMBEDDING_MODEL` | `EMBEDDING_MODEL` | Optional | `"jinaai/jina-clip-v2"` | Text or multimodal embedding model identifier. |
| `AI_SEMANTIC_SEARCH_THRESHOLD` | `SEMANTIC_SEARCH_THRESHOLD` | Optional | `0.75` | Minimum similarity score (`0.0`–`1.0`) for semantic matches. |

### Minimal Embeddings Example

```dotenv
# Required
AI_EMBEDDING_ENABLED=true
AI_EMBEDDING_URL=http://embeddings:8000

# Optional
AI_EMBEDDING_API_KEY=
AI_EMBEDDING_MODEL=jinaai/jina-clip-v2
AI_SEMANTIC_SEARCH_THRESHOLD=0.75
```

### Testing & Reindexing

- **Test connection:** Click **Test Embedding Connection** in **Administration → Settings → AI**.
- **Reindex existing files:** After enabling embeddings on an existing instance or switching models, trigger a full reindex from **Administration → Settings → AI** or run `./FynnCloudServer reindex-files`.

---

## Transactional Email (SMTP)

FynnCloud sends share invitations, password resets, security alerts, and test emails asynchronously through your SMTP server.

### Environment Variables

| Environment Variable | Aliases | Required | Default | Description |
| :--- | :--- | :---: | :--- | :--- |
| `MAIL_SMTP_HOST` | `SMTP_HOST` | **Required** | `""` | SMTP server hostname. Leaving this empty disables outbound email. |
| `MAIL_FROM_ADDRESS` | — | **Required** | `""` | Sender email address (e.g. `noreply@cloud.example.com`). |
| `MAIL_SMTP_USERNAME` | `SMTP_USERNAME` | Conditional | `""` | SMTP login username (required if your mail server requires authentication). |
| `MAIL_SMTP_PASSWORD` | `SMTP_PASSWORD` | Conditional | `""` | SMTP login password *(secret)* (required if your mail server requires authentication). |
| `MAIL_SMTP_PORT` | `SMTP_PORT` | Optional | `587` | SMTP port (`1`–`65535`: typically `587` for STARTTLS, `465` for SSL/TLS, or `25` without encryption). |
| `MAIL_SMTP_ENCRYPTION` | `SMTP_ENCRYPTION` | Optional | `"starttls"` | Connection security: `starttls`, `ssl`, or `none`. |
| `MAIL_FROM_NAME` | — | Optional | `""` | Friendly sender display name (e.g. `FynnCloud`). |

### Minimal SMTP Example

```dotenv
# Required
MAIL_SMTP_HOST=smtp.example.com
MAIL_FROM_ADDRESS=noreply@cloud.example.com

# Required if your SMTP server requires login
MAIL_SMTP_USERNAME=smtp-user
MAIL_SMTP_PASSWORD=your-smtp-password

# Optional
MAIL_SMTP_PORT=587
MAIL_SMTP_ENCRYPTION=starttls
MAIL_FROM_NAME=FynnCloud
```

:::caution[When `MAIL_SMTP_HOST` is not set]
- In **production**, email-sending actions return a **503 Service Unavailable** error rather than silently pretending to succeed.
- In **development**, outgoing emails are printed to server logs so you can test password resets and invitations locally without an SMTP server.
- Configure `MAIL_FROM_ADDRESS` (and optionally `MAIL_FROM_NAME`) before clicking **Send Test Email** in Admin Settings.
:::
