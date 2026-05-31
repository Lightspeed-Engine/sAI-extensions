# Grafana Container Migration Plan

Date: 2026-05-29

Status: proposal only. Do not execute without explicit operator approval for each runtime step.

## Goal

Move the live LSE Grafana runtime from the incorrect `3000` bridge-mode container to the intended LSE deployment shape without losing existing dashboards.

The intended target is Grafana on `3002` with persistent mounts and provisioning enabled. Prometheus should not be rebuilt or recreated for this fix.

## Current Evidence

- Current live container `lse-grafana` is wrong:
  - Docker network mode: `bridge`
  - Port binding: host `3000` to container `3000`
  - Mounts: none
  - Admin password env: `admin`
- Intended compose config says:
  - `network_mode: host`
  - `GF_SERVER_HTTP_PORT=3002`
  - mount `/mnt/the-borg/monitoring/grafana-data:/var/lib/grafana`
  - mount provisioning and dashboards from `LSE-StandAlone-Deployment/monitoring/grafana`
  - admin password: `lse-admin`
- Existing live DB dashboard was exported:
  - Export directory: `/mnt/the-borg/monitoring/grafana-export-20260529-114411`
  - Dashboard: `Gotham SigAuth - Golden Validator`
  - UID: `dfn3ac7e5agowd`
- Existing file-provisioned dashboards on disk:
  - `agent-monitor.json`
  - `ai-spy-full.json`
  - `lse-observability.json`

## Non-Goals

- Do not rebuild Grafana image.
- Do not rebuild Prometheus image.
- Do not recreate Prometheus for this specific fix.
- Do not delete dashboards.
- Do not delete Grafana volumes or databases.
- Do not harden auth/security yet; functionality first, hardening later.
- Do not change the Cursor extension as part of this container move.

## Step 0 - Preserve Current Live Grafana Data

Purpose: ensure the existing wrong-port Grafana state can be restored if the migration goes badly.

Action:

1. Export all dashboards from the live `:3000` Grafana API.
2. Copy the current container internal Grafana database if possible.
3. Record current container inspect output.

Expected proof:

- A timestamped directory under `/mnt/the-borg/monitoring/`.
- `manifest.json` listing all exported dashboards.
- At least one exported JSON file for `dfn3ac7e5agowd`.
- A saved `docker inspect lse-grafana` JSON/text artifact.
- If DB copy is possible, a `grafana.db` backup from the current container.

Stop condition:

- If export fails or DB copy fails, stop and ask operator before any container change.

## Step 1 - Clean Up Temporary Dashboard Debug Instrumentation

Purpose: prevent temporary debugging JavaScript from becoming part of the deployed dashboard.

Action:

1. Remove the temporary debug fetch/WebSocket logging added to `agent-monitor.json`.
2. Validate the JSON.

Expected proof:

- `python3 -m json.tool agent-monitor.json` exits 0.
- `agent-monitor.json` no longer contains `localhost:7924`, `2f3ef2`, or debug instrumentation strings.

Stop condition:

- If JSON validation fails, restore from git or backup and stop.

## Step 2 - Update Compose Definition If Needed

Purpose: make the deployment definition the source of truth before relaunch.

Action:

1. Inspect the intended Grafana service in `standalone-deployment-docker-compose.yml`.
2. Confirm it contains:
   - `container_name: lse-grafana`
   - `network_mode: host`
   - `GF_SERVER_HTTP_PORT=3002`
   - persistent data mount
   - provisioning mount
   - dashboards mount
3. Only edit compose if any of those are missing or wrong.

Expected proof:

- `rg "GF_SERVER_HTTP_PORT=3002|network_mode: host|grafana-data|grafana/provisioning|grafana/dashboards" standalone-deployment-docker-compose.yml`
- If edited, `git diff` shows only Grafana service configuration changes.

Stop condition:

- If compose already matches, do not edit it.
- If changes affect unrelated services, stop and ask operator.

## Step 3 - Relaunch Grafana Only

Purpose: move Grafana to the correct runtime without touching Prometheus.

Action:

Run only the Grafana service from the intended compose file:

```bash
cd /mnt/lightspeed-data/Lightspeed-Engine/LSE-StandAlone-Deployment
docker compose -f standalone-deployment-docker-compose.yml --project-directory . up -d --force-recreate grafana
```

Expected proof:

- `docker inspect lse-grafana` shows:
  - `NetworkMode` is `host`
  - env includes `GF_SERVER_HTTP_PORT=3002`
  - mounts include `/mnt/the-borg/monitoring/grafana-data`
  - mounts include provisioning and dashboards paths
- `ss -tlnp` shows `:3002` listening.
- `:3000` should no longer be the active Grafana endpoint unless another process owns it.

Stop condition:

- If the command tries to recreate Prometheus or unrelated services, stop.
- If `3002` does not listen after recreate, collect logs and stop.

## Step 4 - Verify Grafana Availability

Purpose: prove the new runtime is reachable before importing/restoring anything.

Action:

1. Check local endpoint:
   - `curl -s http://127.0.0.1:3002/api/health`
2. Check remote/Tailscale endpoint:
   - `curl -s http://100.126.175.99:3002/api/health`

Expected proof:

- API health returns JSON with Grafana status.
- Browser can reach `http://100.126.175.99:3002`.

Stop condition:

- If local works but remote fails, debug firewall/bind/network separately.
- Do not import dashboards until endpoint stability is proven.

## Step 5 - Verify Provisioned Dashboards

Purpose: prove file dashboards are now loaded from the intended mounted provisioning path.

Action:

Query the new Grafana API:

```bash
curl -s -u admin:lse-admin http://127.0.0.1:3002/api/search
```

Expected proof:

- Search output includes:
  - `LSE Agent Monitor` with UID `lse-agent-monitor`
  - `AI-Spy Full Agent Monitoring` with UID `aispy-full`
  - `LSE Observability` with UID `lse-observability-v1`

Stop condition:

- If provisioned dashboards are missing, inspect provisioning logs and mounts.
- Do not import old dashboards until provisioning is fixed.

## Step 6 - Restore Current DB-Only Dashboards If Needed

Purpose: preserve dashboards that existed only in the old wrong-port Grafana DB.

Action:

1. Check whether `Gotham SigAuth - Golden Validator` exists in new Grafana.
2. If missing, import the exported JSON from:
   - `/mnt/the-borg/monitoring/grafana-export-20260529-114411/Gotham-SigAuth-Golden-Validator--dfn3ac7e5agowd.json`

Expected proof:

- New Grafana `/api/search` shows `Gotham SigAuth - Golden Validator`.
- Its UID remains `dfn3ac7e5agowd` if possible.

Stop condition:

- If import would overwrite an existing dashboard unexpectedly, stop and ask operator.

## Step 7 - Verify Data Sources And Panels

Purpose: prove Grafana can query Prometheus and dashboard panels are not empty because of datasource misconfiguration.

Action:

1. Query Grafana datasource health.
2. Query Prometheus directly:
   - `curl -s http://127.0.0.1:9090/-/ready`
3. Open dashboards and inspect panel query errors.

Expected proof:

- Prometheus readiness endpoint returns success.
- Grafana datasource test succeeds.
- Panels either show data or show a specific missing metric name.

Stop condition:

- If panels are empty due to missing exporters, do not modify dashboards yet; start/repair exporters separately.

## Step 8 - Dashboard Replay Work After Container Is Correct

Purpose: implement the actual desired product behavior only after the runtime foundation is correct.

Action:

1. Define Braid history API needed by Grafana:
   - time window such as last 6h / 24h / 3d
   - event types
   - sector/component enrichment
2. Build map renderer inside Grafana panel, not iframe.
3. Add replay controls:
   - play/pause
   - speed
   - time window
   - jump to live
4. Keep Prometheus for metrics only.
5. Use Braid/Redis for replay/history payloads.

Expected proof:

- Dashboard can cold-load historical agent activity after refresh.
- Dashboard can replay activity as timelapse.
- Live events continue from current time after replay.

Stop condition:

- If Braid history API is insufficient, fix Braid API first rather than faking replay in Grafana.

## Rollback

If new Grafana on `3002` fails:

1. Keep backup artifacts under `/mnt/the-borg/monitoring/grafana-export-*`.
2. Do not delete old dashboard exports.
3. If old `3000` Grafana is still running, leave it running.
4. If old Grafana was replaced and needed dashboard data is missing, restore from exported dashboard JSON or copied `grafana.db`.

## Operator Approval Gates

Ask for explicit approval before:

- copying DB files out of the running container
- recreating `lse-grafana`
- importing dashboards into new Grafana
- stopping or deleting any old container
- changing Prometheus or any other service

