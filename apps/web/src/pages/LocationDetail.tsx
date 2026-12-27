import { useQuery, useQueryClient } from "@tanstack/react-query";
import { type KeyboardEvent, useEffect, useRef } from "react";
import { useParams, useSearchParams } from "react-router";
import { Actions } from "../components/Actions";
import { AnswersTab } from "../components/AnswersTab";
import { LocationHeader, LocationTabs } from "../components/LocationHeader";
import { RenewalNotice } from "../components/MerchantOnboarding";
import { OverviewTab } from "../components/OverviewTab";
import { PrivacyHelpNotice } from "../components/PrivacyHelpNotice";
import { PromptsTab } from "../components/PromptsTab";
import { SettingsTab } from "../components/SettingsTab";
import { SourcesTab } from "../components/SourcesTab";
import { BackLink, CouldNotLoad } from "../components/StatusPage";
import { SuspensionNotice } from "../components/SuspensionNotice";
import { WebsiteTab } from "../components/WebsiteTab";
import { actionsQuery, hasActions } from "../lib/actions";
import { api } from "../lib/api";
import { draftsBeingWritten, WRITING_MS } from "../lib/drafts";
import { inFlight } from "../lib/location";
import { locationKey, scansKey } from "../lib/locations";
import { neighbour, type Tab, tabBadges, tabFrom, tabsFor } from "../lib/tabs";
import { buildTrend } from "../lib/trend";
import { useViewing } from "../lib/viewing";

export function LocationDetail() {
  const { id = "" } = useParams();
  const queryClient = useQueryClient();
  const [params, setParams] = useSearchParams();
  // What Nearcited would do for this location and what it has done. The tab is there once
  // there is anything to put on it.
  const actions = useQuery(actionsQuery(id));
  const tabs = tabsFor(hasActions(actions.data));
  const tab = tabFrom(params.get("tab"), tabs);
  const { base, readOnly } = useViewing();
  const home = base || "/";
  const tabbar = useRef<HTMLDivElement>(null);
  const queryKey = locationKey(id);
  const historyKey = scansKey(id);
  const refresh = () => {
    queryClient.invalidateQueries({ queryKey });
    queryClient.invalidateQueries({ queryKey: historyKey });
  };

  const detail = useQuery({
    queryKey,
    queryFn: () => api.getLocation(id),
    // Poll only while a scan is under way or a draft is being written.
    refetchInterval: (query) =>
      inFlight(query.state.data?.latest_scan ?? null) ||
      draftsBeingWritten(query.state.data?.tasks) ||
      draftsBeingWritten(query.state.data?.page_tasks)
        ? WRITING_MS
        : false,
  });

  const history = useQuery({ queryKey: historyKey, queryFn: () => api.listScans(id) });
  // The page above polls while a scan is under way. When it sees the scan end, the list of scans
  // behind the score and its chart is stale too, here and in the location switcher, so it is
  // fetched again.
  const latestScan = detail.data?.latest_scan;
  // biome-ignore lint/correctness/useExhaustiveDependencies: the scan changing state is the trigger
  useEffect(() => {
    queryClient.invalidateQueries({ queryKey: scansKey(id) });
  }, [id, latestScan?.id, latestScan?.status]);
  // Already loaded by the page shell, so this reads the cache.
  const me = useQuery({ queryKey: ["me"], queryFn: api.me });
  // Reading through, the organization is a customer's, which the shell has loaded the same way.
  const theirId = detail.data?.location.organization_id;
  const theirs = useQuery({
    queryKey: ["operator-organization", theirId],
    queryFn: () => api.operatorOrganization(theirId ?? ""),
    enabled: readOnly && theirId !== undefined,
  });

  if (detail.isPending) return <p className="page status">Loading location</p>;
  if (detail.isError) {
    return (
      <CouldNotLoad error={detail.error}>
        <BackLink to={home}>Back to locations</BackLink>
      </CouldNotLoad>
    );
  }

  const { location, queries, site } = detail.data;
  const organization = readOnly
    ? theirs.data
    : me.data?.organizations.find((candidate) => candidate.id === location.organization_id);
  const badges = tabBadges({ waiting: actions.data?.waiting.length ?? 0, queries, site });

  /** Swaps the tab in place. If the bar is stuck to the top, the new tab starts at the top. */
  function openTab(next: Tab) {
    setParams(next === "overview" ? {} : { tab: next }, {
      replace: true,
      preventScrollReset: true,
    });
    const top = tabbar.current?.offsetTop ?? 0;
    if (window.scrollY > top) window.scrollTo({ top });
  }

  // Whoever is only reading through an account has no details of it to add.
  const openSettings = readOnly ? undefined : () => openTab("settings");

  function onTabKey(event: KeyboardEvent) {
    const step = event.key === "ArrowRight" ? 1 : event.key === "ArrowLeft" ? -1 : null;
    if (step === null) return;
    event.preventDefault();
    const next = neighbour(tab, step, tabs);
    openTab(next);
    document.getElementById(`tab-${next}`)?.focus();
  }

  return (
    <main>
      <LocationHeader
        detail={detail.data}
        organization={organization}
        home={home}
        readOnly={readOnly}
        onScanStarted={refresh}
      />
      {!readOnly && (
        <div className="loc-notices">
          <PrivacyHelpNotice organizationId={location.organization_id} />
          <SuspensionNotice id={location.id} organizationId={location.organization_id} />
          <RenewalNotice
            id={location.id}
            organizationId={location.organization_id}
            onSettings={tab === "settings" ? undefined : openSettings}
          />
        </div>
      )}
      <LocationTabs
        ref={tabbar}
        tabs={tabs}
        tab={tab}
        badges={badges}
        label={location.name}
        onOpen={openTab}
        onKeyDown={onTabKey}
      />

      <div
        id="tabpanel"
        role="tabpanel"
        aria-labelledby={`tab-${tab}`}
        className={`tab-body${tab === "website" || tab === "answers" ? " narrow" : ""}`}
      >
        {tab === "overview" && (
          <OverviewTab
            detail={detail.data}
            trend={buildTrend(history.data ?? [])}
            actions={actions.data}
            allowances={organization?.allowances}
            readOnly={readOnly}
            onChanged={refresh}
            onOpenTab={openTab}
            onOpenSettings={openSettings}
          />
        )}
        {tab === "actions" && actions.data && (
          <Actions
            actions={actions.data}
            organizationId={location.organization_id}
            readOnly={readOnly}
            onChanged={() => {
              queryClient.invalidateQueries({ queryKey: ["actions", id] });
              queryClient.invalidateQueries({ queryKey: ["actions-waiting"] });
            }}
          />
        )}
        {tab === "prompts" && (
          <PromptsTab
            detail={detail.data}
            organization={organization}
            generated={(me.data?.sample_data ?? false) || (organization?.is_test ?? false)}
            readOnly={readOnly}
            onChanged={refresh}
          />
        )}
        {tab === "sources" && <SourcesTab scanWindow={detail.data.window} />}
        {tab === "website" && (
          <WebsiteTab
            detail={detail.data}
            organization={organization}
            base={base}
            readOnly={readOnly}
            onChanged={refresh}
            onOpenSettings={openSettings}
            onOpenActions={() => {
              // The page's draft may have landed since the actions were read, and with it the
              // action that asks to publish it: read them again, so the tab is there to open.
              queryClient.invalidateQueries({ queryKey: ["actions", id] });
              openTab("actions");
            }}
          />
        )}
        {tab === "answers" && <AnswersTab detail={detail.data} />}
        {tab === "settings" && (
          <SettingsTab
            detail={detail.data}
            organization={organization}
            base={base}
            readOnly={readOnly}
            onChanged={refresh}
          />
        )}
      </div>
    </main>
  );
}
