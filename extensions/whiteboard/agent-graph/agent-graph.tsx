import { ButtonLink, EmptyState } from "@earendil-works/elanor-react";
import { type FacetSelf, PI_WORKSPACE, type SessionId, sessionOf } from "@earendil-works/pi-roam/v1";
import { CodingApp } from "@earendil-works/pi-roam/v1/coding";
import { appView, homePath, LanIcon, useLinks, useMessages, useSelection, useTargetNames } from "@earendil-works/pi-roam/v1/web";
import { TitleBarTitle } from "@earendil-works/pi-roam/v1/web/chrome";
import { Background, Controls, Handle, type NodeProps, Position, ReactFlow, useReactFlow } from "@xyflow/react";
import "@xyflow/react/dist/style.css";
import { type FocusEvent, useEffect, useMemo, useState } from "react";
import { type Agents, doing, useAgents, workWords } from "../agents.ts";
import { statusOf, useAsking, WORDS } from "../asking.ts";
import { messages as statusMessages } from "../messages.ts";
import styles from "./agent-graph.module.css";
import { GraphApp, messages, RecentSessions } from "./contract.ts";
import { type CardNode, graphOf, SIZE } from "./nodes.ts";

const MAX = 20;

export function agentGraph(self: FacetSelf): void {
  appView(self, { id: GraphApp, title: messages.message("title"), icon: LanIcon, component: AgentGraph });
}

export function GraphLink() {
  const { t } = useMessages(messages);
  return (
    <ButtonLink hierarchy="tertiary" href={homePath([], GraphApp)} iconStart={<LanIcon />}>
      {t("title")}
    </ButtonLink>
  );
}

function AgentGraph() {
  const { t } = useMessages(messages);
  const { t: words } = useMessages(statusMessages);
  const links = useLinks();
  const asking = useAsking();
  const list = useSelection(RecentSessions, { workspace: PI_WORKSPACE, screen: GraphApp });
  // The newest first, by when it was made: by last work, the cards would trade places all the time.
  const rows = useMemo(() => (list.kind === "ready" ? list.rows.slice(0, MAX).sort((a, b) => (a.row < b.row ? 1 : -1)) : []), [list]);
  const { workspaces } = useTargetNames({ workspaces: rows.map(({ parent }) => parent) });
  const [agents, setAgents] = useState<ReadonlyMap<string, Agents>>(new Map());
  // The map is fitted to the page once, when it is whole.
  const [whole, setWhole] = useState(false);
  if (!whole && rows.length > 0 && rows.every(({ row }) => agents.has(row))) setWhole(true);

  const sessions = rows.map(({ row, name, parent, attention }) => {
    const status = statusOf(attention, asking.get(row)?.why);
    const its = agents.get(row);
    const href = links.href({ kind: "workspace", workspace: row }, { kind: "app", app: CodingApp });
    return {
      id: row,
      name,
      project: parent,
      status,
      words: status === "working" ? workWords(its, words) : status === "quiet" ? undefined : words(WORDS[status]),
      href,
      subagents: (its?.subagents ?? [])
        .filter(({ run }) => run.kind === "busy" || run.kind === "failed")
        .sort((a, b) => (a.conversation < b.conversation ? -1 : 1))
        .map(({ conversation, name, run }) => ({
          id: conversation,
          name,
          href,
          status: run.kind === "busy" ? ("working" as const) : ("failed" as const),
          words: doing(run, words) ?? words("failedRun"),
        })),
    };
  });
  const names = new Map([...workspaces].map(([id, { name }]) => [id as string, name]));
  const notice = list.kind === "loading" ? undefined : list.kind !== "ready" ? t("failed") : rows.length === 0 ? t("none") : undefined;
  return (
    <div className={styles.page} data-agent-graph="">
      <TitleBarTitle title={t("title")} />
      {rows.map(({ row }) => (
        <Follow key={row} session={sessionOf(row)} tell={setAgents} />
      ))}
      {notice && (
        <EmptyState.Root>
          <EmptyState.Body>
            <EmptyState.Copy>
              <EmptyState.Title level={2}>{notice}</EmptyState.Title>
            </EmptyState.Copy>
          </EmptyState.Body>
        </EmptyState.Root>
      )}
      {whole && !notice && (
        <ReactFlow
          {...graphOf(sessions, names)}
          nodeTypes={NODE_TYPES}
          nodesDraggable={false}
          nodesConnectable={false}
          nodesFocusable={false}
          edgesFocusable={false}
          elementsSelectable={false}
          panOnScroll
          minZoom={0.2}
          fitView
          fitViewOptions={{ maxZoom: 1 }}
        >
          <Background />
          <Controls showInteractive={false} />
        </ReactFlow>
      )}
    </div>
  );
}

/** Tells what the agents of a session do; draws nothing. */
function Follow({
  session,
  tell,
}: {
  readonly session: SessionId;
  readonly tell: (next: (all: ReadonlyMap<string, Agents>) => ReadonlyMap<string, Agents>) => void;
}) {
  const agents = useAgents(session);
  useEffect(() => {
    if (agents) tell((all) => new Map(all).set(session, agents));
  }, [agents, session, tell]);
  return null;
}

const NODE_TYPES = { card: CardView };

function CardView({ data: { name, status, words, href }, positionAbsoluteX: x, positionAbsoluteY: y }: NodeProps<CardNode>) {
  const { getZoom, setCenter } = useReactFlow();
  // A card reached with Tab may be out of sight, and React Flow doesn't scroll.
  const show = (card: HTMLElement) => card.matches(":focus-visible") && setCenter(x + SIZE.width / 2, y + SIZE.height / 2, { zoom: getZoom() });
  const Tag = href ? "a" : "div";
  // "nopan": else the smallest move of a press drags the map, and the link doesn't open.
  return (
    <Tag className={`nopan ${styles.card}`} data-status={status} href={href} onFocus={(event: FocusEvent<HTMLElement>) => show(event.currentTarget)}>
      <Handle type="target" position={Position.Left} />
      <span>{name}</span>
      {words && <small>{words}</small>}
      <Handle type="source" position={Position.Right} />
    </Tag>
  );
}
