# Phase 0 Grafana Runtime Setup Plan

Date: 2026-05-29

Status: approval required before execution.

## Scope

Phase 0 is environment/runtime setup only.

This phase exists to make the Grafana container run in the correct place with the correct mounts so the real dashboard work can happen later.

## Hard Boundaries

- Do not rebuild Prometheus.
- Do not recreate Prometheus.
- Do not change Prometheus config unless a later, separate approved plan proves that is required.
- Do not rebuild Grafana image.
- Do not delete dashboards.
- Do not delete volumes.
- Do not implement dashboard panels, agent controls, replay APIs, methods, classes, or tests in this phase.
- Do not change the Cursor extension in this phase.

## Phase 0 Goal

Relaunch only `lse-grafana` so it uses the intended runtime configuration:

- Grafana reachable on port `3002`.
- Correct persistent Grafana data mount.
- Correct dashboard/provisioning mounts.
- Existing dashboard data preserved before any recreate.
- File-provisioned dashboards visible after relaunch.

## Current Evidence To Reconfirm Before Action

Purpose: verify the runtime problem before touching it.

Action:

1. Inspect the current `lse-grafana` container.
2. Inspect the intended Grafana service in the compose file.

Expected proof:

- Current `docker inspect lse-grafana` shows the live state.
- Compose file shows intended Grafana settings.
- If current state already matches intended state, stop and do not recreate.

Approval gate:

- Inspection is read-only and can be done first.
- Any edit or recreate still requires explicit approval.

## Step 1 - Preserve Existing Grafana Data

Purpose: prevent dashboard loss before any container relaunch.

Action:

1. Export dashboards from the currently running Grafana API.
2. Save a manifest of exported dashboards.
3. Save `docker inspect lse-grafana`.
4. If safe and available, copy the current Grafana SQLite DB from the running container.

Expected proof:

- Timestamped backup directory under `/mnt/the-borg/monitoring/`.
- Dashboard JSON exports are present.
- Manifest lists dashboard titles and UIDs.
- Container inspect artifact is present.
- DB backup is present, or a written note explains why DB copy was unavailable.

Stop condition:

- If dashboard export fails, stop.
- If the currently running Grafana cannot be reached, stop and ask before relaunch.

## Step 2 - Validate Compose Target

Purpose: make sure the relaunch command uses the intended definition.

Action:

Confirm the Grafana service in:

`/mnt/lightspeed-data/Lightspeed-Engine/LSE-StandAlone-Deployment/standalone-deployment-docker-compose.yml`

Expected target values:

- `container_name: lse-grafana`
- `network_mode: host`
- `GF_SERVER_HTTP_PORT=3002`
- persistent data mount to `/var/lib/grafana`
- provisioning mount to `/etc/grafana/provisioning`
- dashboards mount to `/var/lib/grafana/dashboards`

Expected proof:

- Command output or copied lines showing each target value.
- If edit is needed, `git diff` shows only Grafana service changes.

Stop condition:

- If compose is missing required mounts or points to unexpected paths, stop and ask before editing.
- If edit would affect Prometheus or another service, stop.

## Step 3 - Relaunch Grafana Only

Purpose: move only Grafana to the correct runtime configuration.

Action:

Run only the Grafana service recreate:

```bash
cd /mnt/lightspeed-data/Lightspeed-Engine/LSE-StandAlone-Deployment
docker compose -f standalone-deployment-docker-compose.yml --project-directory . up -d --force-recreate --no-deps grafana
```

Expected proof:

- Compose output names only Grafana for recreate/start.
- Command includes `--no-deps` so Prometheus and other dependencies are not recreated.
- `docker inspect lse-grafana` shows `NetworkMode` is `host`.
- `docker inspect lse-grafana` shows `GF_SERVER_HTTP_PORT=3002`.
- `docker inspect lse-grafana` shows the expected data/provisioning/dashboard mounts.
- Port `3002` is listening.

Stop condition:

- If Docker attempts to recreate Prometheus or unrelated containers, stop.
- If Grafana does not start, collect logs and stop.

## Step 4 - Verify Grafana Health

Purpose: prove the relaunched runtime is reachable.

Action:

1. Check local health endpoint on `3002`.
2. Check remote/Tailscale endpoint on `3002` if network access allows.

Expected proof:

- Grafana health endpoint returns valid JSON.
- Browser/API access works on `3002`.

Stop condition:

- If local works but remote fails, treat that as a separate network/firewall issue.
- Do not edit dashboards to hide a runtime/network problem.

## Step 5 - Verify Dashboard Provisioning

Purpose: prove the mounted dashboard files are loaded.

Action:

Query Grafana search API on `3002`.

Expected proof:

- Search output includes expected provisioned dashboards, including the AI-Spy dashboard if present on disk.
- If dashboard provisioning fails, Grafana logs identify the provisioning error.

Stop condition:

- If provisioned dashboards are missing, inspect mounts and Grafana provisioning logs.
- Do not rewrite dashboard JSON until the mount/provisioning problem is understood.

## Step 6 - Restore Exported DB-Only Dashboards If Needed

Purpose: preserve dashboards that only existed in the previous Grafana DB.

Action:

1. Compare exported dashboard manifest to dashboards visible on `3002`.
2. Import only missing DB-only dashboards.

Expected proof:

- Imported dashboards appear in Grafana search.
- No existing provisioned dashboard is overwritten.

Stop condition:

- If an import would overwrite a dashboard, stop and ask.

## Step 7 - Final Phase 0 Report

Purpose: close Phase 0 with evidence, not assumptions.

Action:

Write a short completion report with:

- what was inspected
- what was backed up
- whether compose was edited
- exact container recreate command used
- post-relaunch port/network/mount proof
- dashboard provisioning result
- remaining issues for later phases

Expected proof:

- Report saved under `plans/reviews/` or another approved location.

## Explicit Approval Required Before Execution

Operator approval is required before:

- editing compose
- copying DB files from the running container
- recreating `lse-grafana`
- importing dashboards
- stopping/removing any container

## Later Phases Not Covered Here

These are real requirements, but not Phase 0:

- AI-Spy agent detection
- Braid history/replay API
- Shufti map integration
- EXPECTED vs ACTUAL display
- cost/token/resource tracking
- engage/disengage controls
- Keycloak/governance controls
- Cursor extension bootstrap behavior

