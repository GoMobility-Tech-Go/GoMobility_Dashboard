// A single journey: flow steps, conversion funnel, messages per step, run states, recent runs, pause / stop.
import { useMemo, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { ResponsiveContainer, BarChart, Bar, PieChart, Pie, Cell, XAxis, YAxis, CartesianGrid, Tooltip, LabelList } from "recharts";
import { ArrowLeft, Send, Clock, GitBranch, LogOut, BellRing, Users, Target, IndianRupee, Percent, Pencil, History } from "lucide-react";
import { StatCard, TableCard, Modal } from "../../components/ui";
import { crmGet, crmPost } from "../../api/crm";
import {
  CrmPage, useCrm, useCrmMe, useAction, can, Loading, ErrorNote, Pill, StatusPill, CategoryPill, Hint, ChartCard, ChartTooltip, Legend, Paged,
  NoChartData, RangeButtons, COLORS, CHANNEL, axisTick, gridStroke, inr, num, pct, dt, statusLabel,
} from "./crmShared";
import { TimeCell, ContactCell, runAbout, dim, soft, emailLabel } from "./crmMessageParts";

const STATE_COLOR = { active: COLORS.blue, goal_met: COLORS.green, completed: COLORS.gray, exited: "rgba(255,255,255,0.2)", expired: COLORS.orange, failed: COLORS.red };
const dur = (n) => [n.days && `${n.days} day${n.days > 1 ? "s" : ""}`, n.hours && `${n.hours} h`, n.minutes && `${n.minutes} min`].filter(Boolean).join(" ");

function condText(c = {}) {
  if (c.event) return `Did "${c.event}" happen${c.match ? " (for this item)" : ""}?`;
  if (c.profile) return `Profile ${c.profile} ${c.op}${c.value !== undefined ? " " + JSON.stringify(c.value) : ""}`;
  if (c.ctx) return `Trigger ${c.ctx} ${c.op} ${JSON.stringify(c.value)}`;
  if (c.ctxDaysUntil) return `More than ${c.value} days until ${c.ctxDaysUntil}?`;
  return "—";
}

// "{{ctx.docType}}" → "‹docType›" — readable placeholders in the flow table
const tidy = (t) => String(t || "").replace(/\{\{\s*(?:ctx|profile|contact|org)\.(\w+)\s*\}\}/g, "‹$1›");

function describe(n) {
  if (n.type === "send") {
    return [`Send · ${CHANNEL[n.channel] || n.channel}${n.fallback ? ` → ${CHANNEL[n.fallback] || n.fallback}` : ""}`,
      n.content?.emailKind ? `Email: ${emailLabel(n.content.emailKind)} — goes only while Emails are ON in CRM Settings` : n.content?.title ? `${n.content.title} — ${n.content.body || ""}` : n.content?.templateName ? `Template: ${n.content.templateName}` : n.content?.body || ""];
  }
  if (n.type === "wait") {
    return ["Wait", n.untilCtx ? `Until ${Math.abs(n.offsetDays || 0)} days ${n.offsetDays < 0 ? "before" : "after"} ${n.untilCtx}` : n.untilIstHour != null ? `Until ${n.untilIstHour}:00 IST` : dur(n)];
  }
  if (n.type === "check" || n.type === "branch") return ["Condition", `${condText(n.condition)} Yes → ${n.yes}, No → ${n.no}`];
  if (n.type === "notify_ops") return ["Alert ops team", n.text];
  if (n.type === "exit") return ["End", ""];
  return [n.type, ""];
}

const ICON = { send: Send, wait: Clock, check: GitBranch, branch: GitBranch, exit: LogOut, notify_ops: BellRing };

// Why messages of this journey did not go: each send step's last result per person (sent / not sent + reason /
// still waiting + reason), and messages that went out but the provider failed (Meta limit, app removed …)
function WhyNotSent({ path, days }) {
  const s = useCrm(`${path}/skips`, { params: { days }, refreshMs: 120000 });
  const r = s.data;
  if (!r) return <ErrorNote error={s.error} />;
  const notSent = r.notSent.reduce((a, x) => a + x.n, 0), waiting = r.waiting.reduce((a, x) => a + x.n, 0), prov = r.providerFailed.reduce((a, x) => a + x.n, 0);
  const Rows = ({ items, color }) => items.map((x) => (
    <div key={`${x.label}|${x.channel || ""}`} style={{ display: "flex", justifyContent: "space-between", gap: 12, fontSize: 12.5, padding: "6px 0", borderTop: "1px solid rgba(255,255,255,0.05)" }}>
      <span style={{ color: soft }}>{x.label}{x.channel && <span style={{ color: dim }}> · {CHANNEL[x.channel] || x.channel}</span>}</span><b style={{ color }}>{num(x.n)}</b>
    </div>
  ));
  return (
    <ChartCard title="Why not sent" subtitle={`Last ${days} days · ${num(r.runs)} people entered · ${num(r.steps)} message steps`} style={{ marginBottom: 16 }}>
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(240px,1fr))", gap: 18 }}>
        <div>
          <div style={{ fontSize: 11, color: dim, textTransform: "uppercase", letterSpacing: ".6px" }}>Sent</div>
          <div style={{ fontSize: 24, fontWeight: 800, color: COLORS.gold }}>{num(r.sent)} <span style={{ fontSize: 12, color: dim }}>{r.steps ? pct(r.sent / r.steps) : ""}</span></div>
        </div>
        <div>
          <div style={{ fontSize: 11, color: dim, textTransform: "uppercase", letterSpacing: ".6px" }}>Not sent · {num(notSent)}</div>
          {r.notSent.length ? <Rows items={r.notSent} color={COLORS.red} /> : <div style={{ fontSize: 12, color: dim, marginTop: 6 }}>Nothing</div>}
        </div>
        <div>
          <div style={{ fontSize: 11, color: dim, textTransform: "uppercase", letterSpacing: ".6px" }}>Waiting now · {num(waiting)}</div>
          {r.waiting.length ? <Rows items={r.waiting} color={COLORS.orange} /> : <div style={{ fontSize: 12, color: dim, marginTop: 6 }}>Nobody</div>}
        </div>
        <div>
          <div style={{ fontSize: 11, color: dim, textTransform: "uppercase", letterSpacing: ".6px" }}>Sent but failed · {num(prov)}</div>
          {r.providerFailed.length ? <Rows items={r.providerFailed} color={COLORS.red} /> : <div style={{ fontSize: 12, color: dim, marginTop: 6 }}>None</div>}
        </div>
      </div>
    </ChartCard>
  );
}

export default function CrmJourneyDetailPage() {
  const { key } = useParams();
  const me = useCrmMe();
  const [days, setDays] = useState(30);
  const path = `/journeys/${encodeURIComponent(key)}`;
  const j = useCrm(path);
  const f = useCrm(`${path}/funnel`, { params: { days }, refreshMs: 60000 });
  const [runState, setRunState] = useState("active");   // people list filter
  const runs = useCrm(`${path}/runs`, { params: { ...(runState ? { state: runState } : {}), limit: 200 }, refreshMs: 60000 });
  const versions = useCrm(`${path}/versions`);
  const [viewing, setViewing] = useState(null);   // { version, def }
  const { busy, run } = useAction();
  const d = j.data, fn = f.data;
  // dry run: counts are "would send", not sent, and the money is "cost if sent" (same wording as the overview)
  const globalDry = !!useCrm("/settings").data?.dryRun;
  const dry = globalDry && !d?.liveInDryRun;   // is journey ke liye: live switch ON ho to asli bhejti hai
  const sentWord = dry ? "would send" : "sent";
  const sentTitle = dry ? "Would send" : "Sent";
  const spendTitle = dry ? "Cost if sent" : "Spend";

  const sendNodes = useMemo(() => (d?.nodes || []).filter((n) => n.type === "send" || n.type === "notify_ops").map((n) => ({
    step: n.id, label: `${n.id} · ${n.type === "send" ? (CHANNEL[n.channel] || n.channel) : "Ops alert"}`,
    sent: fn?.nodes?.[n.id]?.sent || 0, failed: fn?.nodes?.[n.id]?.failed || 0, skipped: fn?.nodes?.[n.id]?.skipped || 0,
  })), [d, fn]);
  const funnelData = useMemo(() => {
    if (!fn) return [];
    const firstSend = sendNodes[0]?.sent || 0;
    return [
      { stage: "Entered", value: fn.entered, color: COLORS.blue },
      { stage: dry ? "Would message" : "Messaged", value: Math.min(firstSend, fn.entered), color: COLORS.gold },
      { stage: "Goal met", value: fn.goalWithin, color: COLORS.green },
    ];
  }, [fn, sendNodes, dry]);
  const statePie = useMemo(() => Object.entries(fn?.states || {}).filter(([, v]) => v > 0)
    .map(([s, v]) => ({ name: statusLabel(s), value: v, color: STATE_COLOR[s] || COLORS.gray })), [fn]);
  // A/B test — per-variant conversion (backend funnel.variants). Khaali {} = koi experiment nahi chala → card chhupa.
  const variantRows = useMemo(() => Object.entries(fn?.variants || {})
    .map(([label, v]) => ({ label, entered: v.entered, goalWithin: v.goalWithin, conversion: v.conversion, pct: v.conversion == null ? 0 : +(v.conversion * 100).toFixed(1) })), [fn]);
  const bestVariant = useMemo(() => variantRows.reduce((best, r) => (r.conversion != null && (!best || r.conversion > best.conversion) ? r : best), null), [variantRows]);

  async function toggle() {
    if (!window.confirm(d.enabled ? "Pause this journey?" : "Turn this journey on?")) return;
    await run("toggle", () => crmPost(`${path}/toggle`, { enabled: !d.enabled }), d.enabled ? "Journey paused" : "Journey turned on");
    j.reload();
  }
  // Dry run ON rehte hue sirf is journey ko asli mein chalana (ek-ek journey live karna)
  async function toggleLive() {
    const on = !d.liveInDryRun;
    if (!window.confirm(on
      ? "Send this journey's messages for REAL even though dry run is ON?\n\nOnly this journey goes live — every other journey stays in dry run. Consent, quiet hours, caps and the kill switch still apply."
      : "Put this journey back into dry run? Its messages will only be logged again.")) return;
    await run("live", () => crmPost(`${path}/live`, { live: on }), on ? "This journey now sends for real" : "Back to dry run");
    j.reload();
  }
  async function viewVersion(v) {
    try { setViewing(await crmGet(`${path}/versions/${v}`)); } catch { window.alert("Could not load that version."); }
  }
  async function restore(v) {
    if (!window.confirm(`Restore version ${v}? It is published as a new version; contacts already in the journey finish on their current version.`)) return;
    const r = await run("restore", () => crmPost(`${path}/restore`, { version: v }), null);
    if (r) { window.alert(r.changed ? `Restored — now version ${r.version}.` : "That version is already the current definition."); setViewing(null); j.reload(); versions.reload(); }
  }
  async function stop() {
    if (!window.confirm("End all ACTIVE runs of this journey? No further messages will be sent to them.")) return;
    const r = await run("stop", () => crmPost(`${path}/stop`), null);
    if (r) { window.alert(`${r.stopped} active runs stopped`); runs.reload(); f.reload(); }
  }

  return (
    <CrmPage
      title={d?.name || key}
      subtitle={d ? `${(d.audience?.roles || []).map((r) => r[0].toUpperCase() + r.slice(1)).join(", ")} · priority ${d.priority} · version ${d.version || 1}` : ""}
      actions={
        <>
          <Link to="/crm/journeys" className="btn-outline"><ArrowLeft size={14} /> Journeys</Link>
          {d && can(me, "admin") && <Link to={`/crm/journeys/${encodeURIComponent(key)}/edit`} className="btn-outline"><Pencil size={14} /> Edit</Link>}
          {d && can(me, "admin") && <button className={d.enabled ? "btn-outline" : "btn-gold"} disabled={!!busy} onClick={toggle}>{d.enabled ? "Pause" : "Turn on"}</button>}
          {d && can(me, "admin") && globalDry && (
            <button className={d.liveInDryRun ? "btn-outline" : "btn-gold"} disabled={!!busy} onClick={toggleLive}
              title="Dry run is ON for the whole CRM. This sends only THIS journey's messages for real.">
              {d.liveInDryRun ? "Back to dry run" : "Go live (this journey only)"}
            </button>
          )}
          {d && can(me, "admin") && <button className="btn-danger" disabled={!!busy} onClick={stop}>Stop active runs</button>}
        </>
      }
    >
      <ErrorNote error={j.error} />
      {j.loading && !d && <Loading />}
      {d && (
        <>
          <div style={{ display: "flex", gap: 8, alignItems: "center", marginBottom: 14, flexWrap: "wrap" }}>
            <Pill tone={d.enabled ? "green" : "gray"}>{d.enabled ? "On" : "Off"}</Pill>
            {d.liveInDryRun && globalDry && <Pill tone="red" title="Dry run is ON, but this journey sends real messages">Live — real messages</Pill>}
            <CategoryPill category={d.category} />
            {d.category === "marketing" && d.consentMode === "opt_out" && <Pill tone="orange" title="Company decision: marketing goes to everyone who has not pressed Stop or turned updates off">Sends to all except Stop</Pill>}
            {d.trigger?.event && <Pill tone="blue">Trigger: {d.trigger.event}</Pill>}
            {d.trigger?.type === "schedule" && <Pill tone="blue">Trigger: daily schedule</Pill>}
            {d.goal && <Pill tone="gold">Goal: {d.goal.event} within {d.goal.windowH} h</Pill>}
            <div style={{ flex: 1 }} />
            <RangeButtons value={days} onChange={setDays} />
          </div>

          <ErrorNote error={f.error} />
          {fn && (
            <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill,minmax(200px,1fr))", gap: 14, marginBottom: 16 }}>
              <StatCard label="Entered" value={num(fn.entered)} icon={Users} />
              <StatCard label="Goal met in window" value={num(fn.goalWithin)} icon={Target} iconColor={COLORS.green} iconBg="rgba(52,211,153,0.1)" />
              <StatCard label="Conversion" value={pct(fn.conversion)} icon={Percent} iconColor={COLORS.blue} iconBg="rgba(96,165,250,0.1)" />
              <StatCard label={fn.costPerGoal == null ? spendTitle : "Cost per goal"} value={inr(fn.costPerGoal == null ? fn.costInr : fn.costPerGoal)} icon={IndianRupee} iconColor={COLORS.purple} iconBg="rgba(167,139,250,0.1)" />
            </div>
          )}

          {fn && (
            <div className="crm-1-1">
              <ChartCard title="Conversion Funnel" subtitle={`Last ${days} days`}>
                {!fn.entered ? <NoChartData height={200}>No one entered this journey in this period</NoChartData> : (
                  <ResponsiveContainer width="100%" height={200}>
                    <BarChart data={funnelData} layout="vertical" barSize={26}>
                      <CartesianGrid strokeDasharray="3 3" stroke={gridStroke} horizontal={false} />
                      <XAxis type="number" tick={axisTick} axisLine={false} tickLine={false} allowDecimals={false} />
                      <YAxis type="category" dataKey="stage" tick={{ ...axisTick, fill: "rgba(255,255,255,0.65)", fontSize: 11 }} axisLine={false} tickLine={false} width={78} />
                      <Tooltip content={<ChartTooltip />} cursor={{ fill: "rgba(212,175,55,0.05)" }} />
                      <Bar dataKey="value" name="Contacts" radius={[0, 6, 6, 0]}>
                        {funnelData.map((x) => <Cell key={x.stage} fill={x.color} />)}
                        <LabelList dataKey="value" position="right" style={{ fill: "rgba(255,255,255,0.7)", fontSize: 11 }} />
                      </Bar>
                    </BarChart>
                  </ResponsiveContainer>
                )}
              </ChartCard>

              <ChartCard title="Run Status" subtitle="Where contacts are in this journey">
                {!statePie.length ? <NoChartData height={200} /> : (
                  <>
                    <ResponsiveContainer width="100%" height={170}>
                      <PieChart>
                        <Pie data={statePie} dataKey="value" nameKey="name" cx="50%" cy="50%" outerRadius={70} innerRadius={42} paddingAngle={3} stroke="none">
                          {statePie.map((x) => <Cell key={x.name} fill={x.color} />)}
                        </Pie>
                        <Tooltip content={<ChartTooltip />} />
                      </PieChart>
                    </ResponsiveContainer>
                    <Legend items={statePie} />
                  </>
                )}
              </ChartCard>
            </div>
          )}

          {variantRows.length > 0 && (
            <div style={{ marginBottom: 16 }}>
              <ChartCard title="A/B Test — conversion by version" subtitle={`Last ${days} days · each person always sees the same version`}>
                <ResponsiveContainer width="100%" height={Math.max(120, variantRows.length * 54)}>
                  <BarChart data={variantRows} layout="vertical" barSize={26}>
                    <CartesianGrid strokeDasharray="3 3" stroke={gridStroke} horizontal={false} />
                    <XAxis type="number" tick={axisTick} axisLine={false} tickLine={false} unit="%" allowDecimals={false} domain={[0, "dataMax"]} />
                    <YAxis type="category" dataKey="label" tick={{ ...axisTick, fill: "rgba(255,255,255,0.65)", fontSize: 11 }} axisLine={false} tickLine={false} width={96} />
                    <Tooltip content={<ChartTooltip />} cursor={{ fill: "rgba(212,175,55,0.05)" }} />
                    <Bar dataKey="pct" name="Conversion %" radius={[0, 6, 6, 0]}>
                      {variantRows.map((x) => <Cell key={x.label} fill={bestVariant && x.label === bestVariant.label ? COLORS.green : COLORS.gold} />)}
                      <LabelList dataKey="pct" position="right" formatter={(v) => `${v}%`} style={{ fill: "rgba(255,255,255,0.7)", fontSize: 11 }} />
                    </Bar>
                  </BarChart>
                </ResponsiveContainer>
                <table className="gm-table" style={{ marginTop: 10 }}>
                  <thead><tr><th>Version</th><th>Entered</th><th>Goal met</th><th>Conversion</th><th></th></tr></thead>
                  <tbody>
                    {variantRows.map((r) => (
                      <tr key={r.label}>
                        <td><b>{r.label}</b></td>
                        <td>{num(r.entered)}</td>
                        <td>{num(r.goalWithin)}</td>
                        <td>{pct(r.conversion)}</td>
                        <td>{bestVariant && r.label === bestVariant.label && r.entered > 0 && <Pill tone="green">Winning</Pill>}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                <div style={{ marginTop: 8 }}><Hint>Each person always sees the same version. Pick the winner, make it the step's main message, and remove the test.</Hint></div>
              </ChartCard>
            </div>
          )}

          {sendNodes.length > 0 && fn && (
            <div style={{ marginBottom: 16 }}>
              <ChartCard title="Messages per Step" subtitle={`${sentTitle}, failed and skipped at each send step`}>
                {sendNodes.every((s) => !s.sent && !s.failed && !s.skipped) ? <NoChartData height={180}>No messages sent in this period</NoChartData> : (
                  <>
                    <ResponsiveContainer width="100%" height={200}>
                      <BarChart data={sendNodes} barSize={24}>
                        <CartesianGrid strokeDasharray="3 3" stroke={gridStroke} vertical={false} />
                        <XAxis dataKey="label" tick={{ ...axisTick, fontSize: 10.5 }} axisLine={false} tickLine={false} />
                        <YAxis tick={axisTick} axisLine={false} tickLine={false} width={40} allowDecimals={false} />
                        <Tooltip content={<ChartTooltip />} cursor={{ fill: "rgba(212,175,55,0.05)" }} />
                        <Bar dataKey="sent" name={sentTitle} stackId="s" fill={COLORS.gold} />
                        <Bar dataKey="skipped" name="Skipped" stackId="s" fill={COLORS.orange} />
                        <Bar dataKey="failed" name="Failed" stackId="s" fill={COLORS.red} radius={[4, 4, 0, 0]} />
                      </BarChart>
                    </ResponsiveContainer>
                    <Legend items={[{ name: sentTitle, color: COLORS.gold }, { name: "Skipped", color: COLORS.orange }, { name: "Failed", color: COLORS.red }]} />
                  </>
                )}
              </ChartCard>
            </div>
          )}

          <WhyNotSent path={path} days={days} />

          <div style={{ marginBottom: 16 }}>
            <TableCard title="Journey Flow" icon="🧭">
              <Paged rows={d.nodes}>{(pageRows) => (
              <table className="gm-table">
                <thead><tr><th>Step</th><th>Action</th><th>Details</th><th>Messages ({days}D)</th><th>{spendTitle}</th></tr></thead>
                <tbody>
                  {pageRows.map((n) => {
                    const Icon = ICON[n.type] || GitBranch;
                    const [what, raw] = describe(n);
                    const detail = tidy(raw);
                    const st = fn?.nodes?.[n.id];
                    return (
                      <tr key={n.id}>
                        <td style={{ whiteSpace: "nowrap" }}><span style={{ display: "inline-flex", alignItems: "center", gap: 7 }}><Icon size={14} color="#D4AF37" /> {n.id}</span></td>
                        <td style={{ whiteSpace: "nowrap" }}>{what}</td>
                        <td style={{ fontSize: 12, maxWidth: 480 }}>{detail}</td>
                        <td>{st ? <>{num(st.sent)} {sentWord}{st.failed ? ` · ${st.failed} failed` : ""}{st.skipped ? ` · ${st.skipped} skipped` : ""}</> : n.type === "send" ? "0" : ""}</td>
                        <td>{st?.costInr ? inr(st.costInr) : ""}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
              )}</Paged>
            </TableCard>
          </div>

          <div style={{ marginBottom: 16 }}>
            <TableCard title="Version History" icon={<History size={14} />}>
              <Paged rows={versions.data}>{(pageRows) => (
              <table className="gm-table">
                <thead><tr><th>Version</th><th>Published by</th><th>When</th><th></th></tr></thead>
                <tbody>
                  {pageRows.map((v) => (
                    <tr key={v.version}>
                      <td>v{v.version} {v.version === d.version && <Pill tone="green">Current</Pill>}</td>
                      <td style={{ fontSize: 12 }}>{v.createdBy === "seed" ? "Catalog (deploy)" : v.createdBy === "backfill" ? "Initial" : v.createdBy}</td>
                      <td>{dt(v.createdAt)}</td>
                      <td style={{ textAlign: "right", whiteSpace: "nowrap" }}>
                        <button className="btn-outline btn-xs" onClick={() => viewVersion(v.version)}>View</button>{" "}
                        {can(me, "admin") && v.version !== d.version && <button className="btn-outline btn-xs" disabled={!!busy} onClick={() => restore(v.version)}>Restore</button>}
                      </td>
                    </tr>
                  ))}
                  {versions.data && !versions.data.length && <tr><td colSpan={4} style={{ textAlign: "center", color: "rgba(255,255,255,0.35)" }}>No history yet</td></tr>}
                </tbody>
              </table>
              )}</Paged>
            </TableCard>
          </div>
          <Modal open={!!viewing} onClose={() => setViewing(null)} title={viewing ? `Version ${viewing.version}` : ""} maxWidth={760}>
            {viewing && (
              <>
                <Hint>Published by {viewing.createdBy} · {dt(viewing.createdAt)}</Hint>
                <pre style={{ marginTop: 12, maxHeight: 460, overflow: "auto", background: "rgba(0,0,0,0.25)", border: "1px solid rgba(212,175,55,0.12)", borderRadius: 10, padding: 14, fontSize: 12, color: "rgba(255,255,255,0.8)", fontFamily: "Consolas, monospace" }}>
                  {JSON.stringify(viewing.def, null, 2)}
                </pre>
                {can(me, "admin") && viewing.version !== d.version && (
                  <div style={{ display: "flex", justifyContent: "flex-end", marginTop: 12 }}>
                    <button className="btn-gold" disabled={!!busy} onClick={() => restore(viewing.version)}>Restore this version</button>
                  </div>
                )}
              </>
            )}
          </Modal>

          <TableCard
            title={`People in this journey${runs.data ? ` (${num(runs.data.length)}${runs.data.length === 200 ? "+" : ""})` : ""}`} icon="👥"
            actions={
              <select className="gm-input" style={{ width: 190 }} value={runState} onChange={(e) => setRunState(e.target.value)}>
                {[["active", "In the journey now"], ["goal_met", "Goal met"], ["completed", "Completed"], ["exited", "Exited"], ["expired", "Expired"], ["failed", "Failed"], ["", "Everyone"]]
                  .map(([v, l]) => <option key={v} value={v}>{l}</option>)}
              </select>
            }
            footer={<span style={{ fontSize: 11.5, color: dim }}>Click a name to open that person's full history · most recently updated first</span>}
          >
            {runs.loading && !runs.data ? <Loading /> : (
              <Paged rows={runs.data} resetKey={runState}>{(pageRows) => (
              <table className="gm-table">
                <thead><tr><th>Person</th><th>Started</th><th>Status</th><th>Current step</th><th>Next action</th><th>About</th><th>Goal met</th></tr></thead>
                <tbody>
                  {pageRows.map((r) => {
                    const node = (d.nodes || []).find((n) => n.id === r.currentNode);
                    const [what, detail] = node ? describe(node) : ["", ""];
                    return (
                      <tr key={r._id}>
                        <td><ContactCell name={r.name} phone={r.phone} userId={r.userId} /></td>
                        <td><TimeCell at={r.enteredAt} /></td>
                        <td><StatusPill status={r.state} /></td>
                        <td style={{ fontSize: 12, maxWidth: 300 }}>
                          <div style={{ color: "rgba(255,255,255,0.85)" }}>{r.currentNode || "—"}{what ? ` · ${what}` : ""}</div>
                          {detail && <div style={{ color: dim, fontSize: 10.5, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }} title={tidy(detail)}>{tidy(detail)}</div>}
                        </td>
                        <td>{r.state === "active" ? <TimeCell at={r.nextActionAt} /> : <span style={{ color: dim }}>—</span>}</td>
                        <td style={{ fontSize: 12, color: soft }}>{runAbout(r)}</td>
                        <td style={{ fontSize: 12 }}>{r.goalMetAt ? `${dt(r.goalMetAt)}${r.goalWithinWindow ? "" : " (late)"}` : "—"}</td>
                      </tr>
                    );
                  })}
                  {runs.data && !runs.data.length && <tr><td colSpan={7} style={{ textAlign: "center", color: "rgba(255,255,255,0.35)" }}>No one {runState === "active" ? "is in this journey right now" : "in this state"}</td></tr>}
                </tbody>
              </table>
              )}</Paged>
            )}
          </TableCard>
          <div style={{ marginTop: 12 }}>
            <Hint>Pause keeps runs where they are and resumes them when turned back on (runs paused for more than 24 hours expire instead of sending late messages). Stop ends all active runs immediately.</Hint>
          </div>
        </>
      )}
    </CrmPage>
  );
}
