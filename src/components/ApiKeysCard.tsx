"use client";

import { useCallback, useEffect, useState } from "react";
import { api, ApiError } from "@/lib/api-client";
import type { ApiKeyInfo } from "@/lib/types";
import { useGate } from "./SecretGate";

const day = (iso: string) => new Date(iso).toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" });

/** Settings card: create and revoke the keys AI assistants use. */
export function ApiKeysCard({ onCopy }: { onCopy: (text: string, label: string) => void }) {
  const { lock } = useGate();
  const [keys, setKeys] = useState<ApiKeyInfo[] | null>(null);
  const [name, setName] = useState("");
  const [canWrite, setCanWrite] = useState(false);
  const [created, setCreated] = useState<{ key: string; info: ApiKeyInfo } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const fail = useCallback(
    (e: unknown) => {
      if (e instanceof ApiError && e.status === 401) lock();
      else setError((e as Error).message);
    },
    [lock],
  );

  useEffect(() => {
    api<{ keys: ApiKeyInfo[] }>("/api/keys")
      .then((res) => setKeys(res.keys))
      .catch(fail);
  }, [fail]);

  async function create(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const res = await api<{ key: string; info: ApiKeyInfo }>("/api/keys", {
        method: "POST",
        body: JSON.stringify({ name: name.trim(), canWrite }),
      });
      setCreated(res);
      setKeys((k) => [...(k ?? []), res.info]);
      setName("");
    } catch (err) {
      fail(err);
    } finally {
      setBusy(false);
    }
  }

  async function revoke(k: ApiKeyInfo) {
    if (!window.confirm(`Revoke "${k.name}"? Anything using this key stops working right away.`)) return;
    setBusy(true);
    setError(null);
    try {
      await api(`/api/keys/${k.id}`, { method: "DELETE" });
      setKeys((all) => (all ?? []).filter((x) => x.id !== k.id));
      if (created?.info.id === k.id) setCreated(null);
    } catch (err) {
      fail(err);
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="card mt-4 p-4">
      <h2 className="font-semibold">AI keys</h2>
      <p className="mt-1 text-sm text-muted">
        Let Claude or another assistant see your hours, or fix your shifts too. No key can delete shifts, change settings
        or your rate, or manage keys.
      </p>

      {created && (
        <div className="mt-3 rounded-lg bg-warn-soft p-3 text-sm text-warn-text">
          <p className="font-medium">Set up {created.info.name} now. These won&apos;t be shown again.</p>
          <p className="mt-1">
            Anyone who has them can see your hours and pay{created.info.canWrite && " and change your shifts"} until you
            revoke the key.
          </p>
          {created.info.canWrite ? (
            <>
              <Secret
                label="Connector URL"
                hint="For assistants that support custom connectors (MCP), like Claude."
                value={`${window.location.origin}/api/mcp`}
                onCopy={onCopy}
              />
              <Secret
                label="Authorization header"
                hint="Goes with the connector URL."
                value={`Bearer ${created.key}`}
                onCopy={onCopy}
              />
              <Secret
                label="Sign-in link"
                hint="For assistants that use a web browser. Opens this app, signed in."
                value={`${window.location.origin}/#secret=${created.key}`}
                onCopy={onCopy}
              />
            </>
          ) : (
            <Secret
              label="Private link"
              hint="Paste it into the assistant."
              value={`${window.location.origin}/api/ai?token=${created.key}`}
              onCopy={onCopy}
            />
          )}
          <button type="button" className="btn-secondary mt-3 px-2 py-1 text-xs" onClick={() => setCreated(null)}>
            Done
          </button>
        </div>
      )}

      {keys && keys.length > 0 && (
        <ul className="mt-3 divide-y divide-border text-sm">
          {keys.map((k) => (
            <li key={k.id} className="flex items-center gap-2 py-2">
              <div className="min-w-0 flex-1">
                <p className="truncate font-medium">
                  {k.name} <span className="font-mono text-xs font-normal text-muted">…{k.hint}</span>
                </p>
                <p className="text-xs text-muted">
                  {k.canWrite ? "Can add and edit shifts" : "Read only"} · created {day(k.createdAt)} ·{" "}
                  {k.lastUsedAt ? `last used ${day(k.lastUsedAt)}` : "never used"}
                </p>
              </div>
              <button
                type="button"
                className="btn-danger px-2 py-1 text-xs"
                aria-label={`Revoke ${k.name}`}
                disabled={busy}
                onClick={() => revoke(k)}
              >
                Revoke
              </button>
            </li>
          ))}
        </ul>
      )}

      <form onSubmit={create} className="mt-3 space-y-3">
        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className="label" htmlFor="key-name">
              Name
            </label>
            <input
              id="key-name"
              className="input"
              maxLength={50}
              placeholder="e.g. Claude"
              autoComplete="off"
              value={name}
              onChange={(e) => setName(e.target.value)}
              required
            />
          </div>
          <div>
            <label className="label" htmlFor="key-access">
              Access
            </label>
            <select
              id="key-access"
              className="input"
              value={canWrite ? "write" : "read"}
              onChange={(e) => setCanWrite(e.target.value === "write")}
            >
              <option value="read">Read only</option>
              <option value="write">Can edit</option>
            </select>
          </div>
        </div>
        {error && <p className="text-sm text-danger">{error}</p>}
        <div className="flex justify-end">
          <button className="btn-primary" disabled={busy || !name.trim()}>
            Create key
          </button>
        </div>
      </form>
    </section>
  );
}

function Secret({
  label,
  hint,
  value,
  onCopy,
}: {
  label: string;
  hint: string;
  value: string;
  onCopy: (text: string, label: string) => void;
}) {
  return (
    <div className="mt-3 flex items-start gap-2">
      <div className="min-w-0 flex-1">
        <p className="font-medium">{label}</p>
        <p className="text-xs">{hint}</p>
        <p className="mt-1 break-all font-mono text-xs">{value}</p>
      </div>
      <button
        type="button"
        className="btn-secondary px-2 py-1 text-xs"
        aria-label={`Copy ${label.toLowerCase()}`}
        onClick={() => onCopy(value, label)}
      >
        Copy
      </button>
    </div>
  );
}
