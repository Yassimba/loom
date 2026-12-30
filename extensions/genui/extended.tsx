import { Button } from "@earendil-works/elanor-react";
import { BACKGROUND_CONTEXT, checkValue, type SessionId } from "@earendil-works/pi-roam/v1";
import type { ConversationKey } from "@earendil-works/pi-roam/v1/harness";
import { ErrorLine, useHeld, useMessages } from "@earendil-works/pi-roam/v1/web";
import { type ComponentType, createContext, Component as ReactComponent, type ReactNode, useContext, useEffect, useState } from "react";
import type { Component } from "./contract.ts";
import { type Renderer, type RendererProps, rendererKey } from "./contract.web.ts";
import { messages } from "./messages.ts";
import type { Library, OpenUi, OpenUiComponent } from "./openui.d.ts";
import { type Owner, ViewData } from "./own.ts";
import { isBinding, propertiesOf, requiredOf } from "./schema.ts";

const NO_FIELDS = [] as const;
const SETTLED_MS = 200;
export const CardPlace = createContext<{ readonly session: SessionId; readonly conversation: ConversationKey } | undefined>(undefined);

export function libraryWith(openui: OpenUi, renderers: ReadonlyMap<string, Renderer>, from: Readonly<Record<string, Owner>>): Library {
  const own = openui.library;
  const components: Record<string, OpenUiComponent> = { ...own.components };
  const schema = own.toJSONSchema();
  const properties = { ...schema.properties };
  const $defs = { ...schema.$defs };
  for (const [name, { plugin, title }] of Object.entries(from)) {
    const renderer = renderers.get(rendererKey(plugin, name));
    const fields = Object.keys((renderer && propertiesOf(renderer.component.parameters)) ?? {});
    properties[name] = { $ref: `#/$defs/${name}` };
    $defs[name] = { type: "object", properties: Object.fromEntries(fields.map((field) => [field, {}])) };
    components[name] = renderer
      ? {
          component: ({ props }) => <Extended given={props} openui={openui} plugin={plugin} renderer={renderer} />,
          props: { shape: Object.fromEntries(bindingsOf(renderer.component).map((field) => [field, openui.reactive({})])) },
        }
      : { component: () => <Missing name={name} title={title} />, props: { shape: {} } };
  }
  const merged = { ...schema, properties, $defs };
  return { ...own, components, toJSONSchema: () => merged };
}

const bindingsOf = ({ parameters }: Component) => Object.entries(propertiesOf(parameters) ?? {}).flatMap(([name, schema]) => (isBinding(schema) ? [name] : []));

function Missing({ name, title }: { readonly name: string; readonly title: string }) {
  const { t } = useMessages(messages);
  return <ErrorLine text={t("missing", name, title)} />;
}

type ExtendedProps = { readonly plugin: string; readonly renderer: Renderer; readonly openui: OpenUi; readonly given: Record<string, unknown> };

function Extended({ plugin, renderer: { component, render }, openui, given }: ExtendedProps) {
  const { t } = useMessages(messages);
  const place = useContext(CardPlace);
  const { name, parameters, viewData } = component;
  const fields = new Map(bindingsOf(component).map((field) => [field, openui.useStateField(field, given[field])]));
  const filled: Record<string, unknown> = {};
  for (const [field, value] of Object.entries(given)) {
    const now = fields.has(field) ? fields.get(field)!.value : value;
    if (now !== undefined && now !== null && !(fields.has(field) && now === "")) filled[field] = now;
  }
  const required = requiredOf(parameters);
  if (required.some((field) => !(field in given))) return <ErrorLine text={t("partFailed")} />;
  if (required.some((field) => filled[field] === undefined || filled[field] === "")) return null;
  if (!place) return null;
  if (checkValue(parameters, filled)) return <ErrorLine text={t("broken", name)} />;
  const show = (data: unknown) => {
    const View = render as unknown as ComponentType<RendererProps<Record<string, unknown>, unknown>>;
    return <View {...place} parameters={filled} set={(field, value) => fields.get(field)?.setValue(value)} viewData={data} />;
  };
  return (
    <Guarded broken={t("broken", name)} of={JSON.stringify(filled)}>
      {viewData ? <Loaded name={name} plugin={plugin} parameters={filled} show={show} /> : show(undefined)}
    </Guarded>
  );
}

type LoadedProps = {
  readonly plugin: string;
  readonly name: string;
  readonly parameters: Record<string, unknown>;
  readonly show: (data: unknown) => ReactNode;
};
type Outcome = { readonly asked: string } & ({ readonly data: unknown } | { readonly error: string });

function Loaded({ plugin, name, parameters, show }: LoadedProps) {
  const { t } = useMessages(messages);
  const session = useContext(CardPlace)?.session;
  const held = useHeld(ViewData, session && { session }, NO_FIELDS);
  const [tries, setTries] = useState(0);
  const [outcome, setOutcome] = useState<Outcome>();
  const writer = held.kind === "ready" ? held.held.can.send : undefined;
  const isWriter = writer !== undefined;
  const asked = JSON.stringify([name, parameters, tries]);
  useEffect(() => {
    if (!writer) return;
    let gone = false;
    const wait = setTimeout(
      () =>
        writer.load({ plugin, component: name, parameters }, BACKGROUND_CONTEXT).then(
          (data) => gone || setOutcome({ asked, data }),
          (error: unknown) => gone || setOutcome({ asked, error: error instanceof Error ? error.message : String(error) }),
        ),
      outcome ? SETTLED_MS : 0,
    );
    return () => {
      gone = true;
      clearTimeout(wait);
    };
  }, [isWriter, asked]);
  if (held.kind === "failed") return <ErrorLine text={held.error} />;
  if (held.kind === "unavailable" && held.why) return <ErrorLine text={held.why} />;
  if (held.kind !== "loading" && !writer) return <ErrorLine text={t("cantLoad")} />;
  if (outcome?.asked !== asked) return <p aria-busy="true">{t("loading")}</p>;
  if ("data" in outcome) return show(outcome.data);
  return (
    <div>
      <ErrorLine text={outcome.error} />
      <Button onClick={() => setTries(tries + 1)}>{t("retry")}</Button>
    </div>
  );
}

type GuardedProps = { readonly broken: string; readonly of?: string; readonly children: ReactNode };
export class Guarded extends ReactComponent<GuardedProps, { readonly failed: boolean }> {
  override state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  override componentDidUpdate(before: GuardedProps) {
    if (this.state.failed && before.of !== this.props.of) this.setState({ failed: false });
  }
  override render() {
    return this.state.failed ? <ErrorLine text={this.props.broken} /> : this.props.children;
  }
}
