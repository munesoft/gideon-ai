# Gideon privacy policy

_Applies to the Gideon desktop application. Last updated: 2027-01-01._

## The short version

Gideon is local-first. Your conversations, files, memories, and credentials stay on your device. Gideon (the software) sends data to exactly two kinds of places, both chosen by you: the AI providers you configure, and MCP servers you approve. There is no Gideon analytics server; telemetry is an opt-in, on-device aggregate.

## What is stored, and where

Everything listed in [DATA.md](DATA.md), all inside your OS user profile. Provider API keys are encrypted with your operating system's credential facilities and never appear in the database, exports, logs, traces, or diagnostics.

## What leaves your device

- **Prompts and selected context** go to the AI provider you configured, under that provider's privacy terms, when you send a message, run a mission, or when an automation you switched to live runs. In Act mode this includes the files, command output, and web pages the agent reads. If that provider fails, Gideon may use another connection you saved, and says so. Local-only mode prevents all cloud provider calls.
- **Saved memories** are sent with a message only when you switch on Memory. Sensitive memories are only sent to a model on this computer.
- **Tool calls** you approved go to MCP servers you enabled, limited by their granted scopes.
- **Nothing else.** Traces, receipts, memory, audit logs, and quota counters are local. Diagnostics leave only when you export the file yourself, and they are redacted.

## Optional accounts and sync

Accounts are optional and local; they exist to derive an end-to-end encryption key from a passphrase we never store. Sync envelopes and backups are AES-256-GCM encrypted **before** they exist as files; any future sync transport carries only these envelopes, unreadable without your passphrase.

## Your controls

Inspect, edit, pin, export, and delete memories; export all data in a documented format; create and restore encrypted backups; delete any category or everything (typed confirmation); delete the account. Sensitive memory is never stored without explicit consent. Organization legal hold, when enabled by an administrator on a team deployment, pauses deletion.

## Children and sensitive use

Gideon is not directed at children under 13 and does not build advertising profiles of anyone.

## Changes

Material changes to this policy appear in the release notes before they take effect.
