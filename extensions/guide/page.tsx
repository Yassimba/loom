import { Markdown } from "@earendil-works/elanor-markdown/react";
import { Button, ButtonLink, Collapsible, Tabs } from "@earendil-works/elanor-react";
import {
  CheckIcon,
  ChevronRightIcon,
  type Command,
  ErrorLine,
  homePath,
  MenuBookIcon,
  useCommand,
  useHeld,
  useLinkHref,
  useMessages,
  usePageSlot,
} from "@earendil-works/pi-roam/v1/web";
import { PluginsApp } from "@earendil-works/pi-roam/v1/web/chrome";
import { useRoute } from "@earendil-works/pi-roam/v1/web/kit";
import { type ReactNode, useEffect, useState } from "react";
import { Loom } from "./contract.ts";
import { type Tab, TabShown } from "./contract.web.ts";
import styles from "./guide.module.css";
import { messages } from "./messages.ts";
import { NewsPicture } from "./pictures.tsx";
import { guide } from "./plugin.ts";
import { type Feature, fullName, GOALS, type News, type Step } from "./src/features.ts";
import { newsFor, nextStep, stepsFor, unseen, withSeen } from "./src/progress.ts";
import { UpdateLine, useUpdate } from "./update.tsx";
import { useGuidePage, useHelp, useOwner, useParts, useProgress } from "./use-guide.ts";

const RELEASES = ["version", "releases"] as const;

export const OpenGuide: Command = { id: guide.id("open"), title: messages.message("open"), icon: MenuBookIcon };
export const OpenNews: Command = { id: guide.id("news"), title: messages.message("openNews"), icon: MenuBookIcon };

export function GuideCommands() {
  const page = useGuidePage();
  useCommand(OpenGuide, page && (() => page.open("start")));
  useCommand(OpenNews, page && (() => page.open("news")));
  return null;
}

export function useUnseen(): readonly News[] {
  const owner = useOwner();
  const parts = useParts();
  const { progress } = useProgress();
  return parts && progress ? unseen(newsFor(parts.isOn, owner), progress.seen) : [];
}

export function GuideLink() {
  const { t } = useMessages(messages);
  const route = useRoute();
  const page = useGuidePage();
  const news = useUnseen().length;
  const update = useUpdate();
  if (!page) return null;
  const here = (route.kind === "target" || route.kind === "at") && route.target.kind === "thing" && route.target.thing === page.thing;
  return (
    <ButtonLink
      aria-current={here ? "page" : undefined}
      className={styles.link}
      hierarchy="tertiary"
      href={page.href}
      iconStart={<MenuBookIcon />}
      onClick={() => (news > 0 || update) && page.setTab("news")}
    >
      {t("title")}
      {update || news > 0 ? <span className={styles.new}>{update ? t("update") : t("countNew", news)}</span> : null}
    </ButtonLink>
  );
}

/** Marks the row that Pi adds for the page, so the CSS can hide it. The sidebar already has {@link GuideLink}. */
export function OwnRow() {
  return <span data-guide-own-row="" />;
}

export function GuidePage() {
  const { t } = useMessages(messages);
  const [tab, setTab] = usePageSlot(TabShown);
  const news = useUnseen().length;
  const { progress, save, error } = useProgress();
  const isNew = progress && (progress.seen === null || (tab === "news" && news > 0));
  useEffect(() => {
    if (isNew) save(withSeen(progress));
  }, [isNew, progress, save]);
  return (
    <div className={styles.page}>
      <Tabs.Root className={styles.tabs} onValueChange={(to) => setTab(to as Tab)} value={tab}>
        <Tabs.List aria-label={t("title")}>
          <Tabs.Tab value="start">{t("start")}</Tabs.Tab>
          <Tabs.Tab value="news">
            {t("news")}
            {news > 0 ? <span className={styles.new}>{t("countNew", news)}</span> : null}
          </Tabs.Tab>
          <Tabs.Indicator />
        </Tabs.List>
        <Tabs.Panel value="start">
          <Start />
        </Tabs.Panel>
        <Tabs.Panel value="news">
          <WhatIsNew />
        </Tabs.Panel>
      </Tabs.Root>
      <ErrorLine text={error} />
    </div>
  );
}

function Start() {
  const { t } = useMessages(messages);
  const owner = useOwner();
  const parts = useParts();
  const { progress } = useProgress();
  if (!parts || !progress) return null;
  const steps = stepsFor(parts.isOn);
  const next = nextStep(parts.isOn, progress.done);
  const done = steps.filter(({ id }) => progress.done.includes(id)).length;
  return (
    <>
      {steps.length > 0 ? (
        <section>
          <h1>{t(next ? "tryFirst" : "knowBasics")}</h1>
          <p className={styles.quiet}>
            {t(next ? "tryFirstWhat" : "knowBasicsWhat")} {done > 0 && next ? t("progress", done, steps.length) : null}
          </p>
          <Steps key={next?.id ?? ""} done={progress.done} first={next?.id} steps={steps} />
        </section>
      ) : null}
      <section>
        <h2>{t("more")}</h2>
        {GOALS.map(({ title, features }) => (
          <Fold key={title} title={title}>
            <ul className={styles.features}>
              {features
                .filter((it) => parts.titleOf(it.plugin) && (owner || !it.owner))
                .map((it) => (
                  <FeatureRow feature={it} isOn={parts.isOn(it.plugin)} key={it.does} title={parts.titleOf(it.plugin) ?? ""} />
                ))}
            </ul>
          </Fold>
        ))}
      </section>
    </>
  );
}

type StepsProps = { readonly steps: readonly Step[]; readonly done: readonly string[]; readonly first: string | undefined };

function Steps({ steps, done, first }: StepsProps) {
  const { t } = useMessages(messages);
  const help = useHelp();
  const [open, setOpen] = useState(first);
  return (
    <ol className={styles.steps}>
      {steps.map((step, index) => {
        const isDone = done.includes(step.id);
        return (
          <li key={step.id}>
            <Collapsible.Root onOpenChange={(to) => setOpen(to ? step.id : undefined)} open={open === step.id}>
              <h3>
                <Collapsible.Trigger className={styles.step}>
                  <span className={styles.mark} data-done={isDone ? "" : undefined}>
                    {isDone ? <CheckIcon /> : index + 1}
                  </span>
                  {step.does}
                  {isDone ? <span className={styles.end}>{t("done")}</span> : null}
                </Collapsible.Trigger>
              </h3>
              <Collapsible.Panel>
                <div className={styles.inside}>
                  <p>{step.what}</p>
                  <Button data-guide-try={step.id} hierarchy={isDone ? "secondary" : "primary"} onClick={() => help(step.id, step.prompt)}>
                    {t(isDone ? "again" : "tryIt")}
                  </Button>
                </div>
              </Collapsible.Panel>
            </Collapsible.Root>
          </li>
        );
      })}
    </ol>
  );
}

function Fold({ title, isOpen, children }: { readonly title: string; readonly isOpen?: boolean; readonly children: ReactNode }) {
  return (
    <Collapsible.Root className={styles.fold} defaultOpen={isOpen ?? false}>
      <h3>
        <Collapsible.Trigger>
          {title}
          <ChevronRightIcon />
        </Collapsible.Trigger>
      </h3>
      <Collapsible.Panel>{children}</Collapsible.Panel>
    </Collapsible.Root>
  );
}

type FeatureRowProps = {
  readonly feature: Feature;
  readonly isOn: boolean;
  readonly title: string;
};

function FeatureRow({ feature: { plugin, does, what, prompt, how, needs }, isOn, title }: FeatureRowProps) {
  const { t } = useMessages(messages);
  const help = useHelp();
  const about = [t("partOf", title), ...(needs ? [t("needs", needs)] : [])].join(" · ");
  return (
    <li>
      <h4>{does}</h4>
      <p className={styles.quiet}>{what}</p>
      {isOn && how ? <p>{how}</p> : null}
      {isOn ? (
        <div className={styles.row}>
          {prompt ? (
            <Button hierarchy="secondary" onClick={() => help(null, prompt)}>
              {t("tryIt")}
            </Button>
          ) : null}
          <small>{about}</small>
        </div>
      ) : (
        <Off plugin={plugin} title={title} />
      )}
    </li>
  );
}

function Off({ plugin, title }: { readonly plugin: string; readonly title: string }) {
  const { t } = useMessages(messages);
  const owner = useOwner();
  const href = useLinkHref();
  return (
    <p className={styles.quiet}>
      {t("off", title)} {owner ? <a href={href(homePath(["plugin", fullName(plugin)], PluginsApp))}>{t("turnOn")}</a> : t("askOwner")}
    </p>
  );
}

function WhatIsNew() {
  const { t } = useMessages(messages);
  const owner = useOwner();
  const parts = useParts();
  const hold = useHeld(Loom, {}, RELEASES);
  if (hold.kind === "failed") return <ErrorLine text={hold.error} />;
  if (hold.kind !== "ready" || !parts) return null;
  const { version, releases } = hold.held.data;
  const news = newsFor(parts.isOn, owner);
  return (
    <>
      <UpdateBox />
      <section>
        <h1>{t("news")}</h1>
        <p className={styles.quiet}>{t("version", version)}</p>
        {news.length === 0 ? <p>{t("noNews")}</p> : null}
        <ul className={styles.news}>
          {news.map((it) => (
            <NewsRow key={it.id} news={it} />
          ))}
        </ul>
      </section>
      <section>
        {releases.map(({ version, bigger, smaller }, index) => (
          <Fold isOpen={index === 0} key={version} title={t("everything", version)}>
            <Changes entries={bigger} title={t("bigger")} />
            <Changes entries={smaller} title={t("smaller")} />
          </Fold>
        ))}
      </section>
    </>
  );
}

/** What an owner gets when they update. */
function UpdateBox() {
  const { t } = useMessages(messages);
  const update = useUpdate();
  if (!update) return null;
  return (
    <section>
      <UpdateLine update={update} />
      <Changes entries={update.changes.flatMap(({ bigger }) => bigger)} title={t("bigger")} />
      <Changes entries={update.changes.flatMap(({ smaller }) => smaller)} title={t("smaller")} />
    </section>
  );
}

function NewsRow({ news }: { readonly news: News }) {
  const { t } = useMessages(messages);
  const help = useHelp();
  return (
    <li>
      <NewsPicture of={news.picture} />
      <div>
        <h2>{news.title}</h2>
        <p className={styles.quiet}>{news.what}</p>
        <p>{news.how}</p>
        {news.prompt ? <Button onClick={() => help(null, news.prompt)}>{t("tryIt")}</Button> : null}
      </div>
    </li>
  );
}

function Changes({ title, entries }: { readonly title: string; readonly entries: readonly string[] }) {
  if (entries.length === 0) return null;
  return (
    <>
      <h4 className={styles.kind}>{title}</h4>
      <ul className={styles.changes}>
        {entries.map((it) => (
          <li key={it}>
            <Markdown text={it} />
          </li>
        ))}
      </ul>
    </>
  );
}
