import { useState } from "react";
import { Check, Copy, LoaderCircle, Play, RefreshCw, Settings2, Square } from "lucide-react";
import { AnimatePresence } from "motion/react";
import { testServer, useTestServer } from "../lib/server";
import type { ServerState } from "../lib/backend";
import Collapse from "./Collapse";
import { Panel, Tool } from "./Panel";
import { primary, secondary } from "./rows";

const states: Record<ServerState, { label: string; color: string }> = {
  stopped: { label: "Stopped", color: "bg-white/40" },
  starting: { label: "Starting …", color: "bg-folder" },
  running: { label: "Running", color: "bg-command" },
  stopping: { label: "Stopping …", color: "bg-folder" },
};

export default function ServerPanel({ open, onSetup }: { open: boolean; onSetup: () => void }) {
  const server = useTestServer();
  const [copied, setCopied] = useState(false);
  const { config, state } = server;
  const address = `localhost:${server.port}`;
  const active = state === "starting" || state === "running";

  async function copy() {
    await navigator.clipboard.writeText(address);
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  }

  if (!open)
    return (
      <Panel title="Test server">
        <p className="px-1.5 text-sm text-white/65">Open a project first.</p>
      </Panel>
    );

  const alert = server.error && <p className="mb-2 px-1.5 text-xs text-danger select-text" role="alert">{server.error}</p>;

  if (!config)
    return (
      <Panel title="Test server">
        {alert}
        {server.loaded && (
          <div className="px-1.5 text-sm">
            <p className="pb-3 text-white/65">Try your scripts on your own Minecraft server that only runs on your PC.</p>
            <button className={primary} onClick={onSetup}>{server.installing && <LoaderCircle size={16} className="animate-spin" />}Set up test server</button>
          </div>
        )}
      </Panel>
    );

  return (
    <Panel title="Test server" tools={<Tool icon={Settings2} label="Change server" onClick={onSetup} />}>
      <div className="scroll-thin min-h-0 flex-1">
        <p className="flex items-center gap-2 px-1.5 text-sm" role="status">
          <span className={`size-2 flex-none rounded-full transition-colors ${states[state].color}`} />
          {states[state].label}
        </p>
        <p className="px-1.5 pt-1 pb-3 text-xs text-white/65">Minecraft {config.minecraft}, Skript {config.skript}</p>
        {alert}

        {active ? (
          <button className={secondary} onClick={testServer.stop}><Square size={14} />Stop</button>
        ) : (
          <button className={primary} disabled={state === "stopping" || server.installing} onClick={testServer.start}>
            {state === "stopping" ? <LoaderCircle size={16} className="animate-spin" /> : <Play size={15} />}Start test server
          </button>
        )}

        <AnimatePresence initial={false}>
          {state === "running" && (
            <Collapse key="address">
              <button className="mt-3 flex w-full items-center gap-2 rounded-lg px-1.5 py-1 text-left hover:bg-white/7" title="Copy address" onClick={copy}>
                <span className="min-w-0 flex-1">
                  <span className="block text-xs text-white/65">Address in Minecraft</span>
                  <span className="block truncate font-code text-[13px]">{address}</span>
                </span>
                {copied ? <Check size={16} className="flex-none text-command" /> : <Copy size={16} className="flex-none text-white/65" />}
              </button>
            </Collapse>
          )}
        </AnimatePresence>

        <label className="mt-3 flex items-start gap-2.5 rounded-lg px-1.5 py-1 text-sm hover:bg-white/7">
          <input className="mt-0.5 size-3.5 flex-none accent-accent" type="checkbox" checked={config.autoUpdate} onChange={(e) => testServer.setAutoUpdate(e.target.checked)} />
          Update automatically on every change
        </label>
        <AnimatePresence initial={false}>
          {active && !config.autoUpdate && (
            <Collapse key="update">
              <button className={`${secondary} mt-2`} onClick={testServer.update}><RefreshCw size={15} />Update scripts</button>
            </Collapse>
          )}
        </AnimatePresence>
        <label className="flex items-start gap-2.5 rounded-lg px-1.5 py-1 text-sm hover:bg-white/7">
          <input className="mt-0.5 size-3.5 flex-none accent-accent" type="checkbox" checked={server.console} onChange={(e) => testServer.showConsole(e.target.checked)} />
          Show console
        </label>
      </div>
    </Panel>
  );
}
