import { createCacheManager } from "./js/features/cache.js";
import { createTestManager } from "./js/features/test.js";
import { SettingsManager } from "./js/features/settings.js";
import { loadApiKeyStatus, saveApiKey, setApiKeyExpanded } from "./js/features/api-key.js";
import { initializeWeightCard } from "./js/components/controls.js";
import { getInput } from "./js/core/utils.js";
import { createCacheActionIcon } from "./js/components/icons.js";
import { StatusFeedback, setStatus } from "./js/components/feedback.js";
import { initializeActionDialog, initializeDialogDismissal } from "./js/components/dialog.js";
import { mountFields } from "./js/components/fields.js";
import { mountFrames } from "./js/components/frame.js";
import { Updater } from "./js/features/updater.js";

import { createDashboard } from "./js/features/dashboard.js";
import { createTutorial } from "./js/features/tutorial.js";
import { createQueue } from "./js/features/queue.js";
import { createLogs } from "./js/features/logs.js";
import { Connection } from "./js/core/connection.js";
import { createServerStatus } from "./js/features/server-status.js";

const dashboard = createDashboard({
    onCacheTab: (active, wasActive) => active ? cache.enter() : cache.leave(wasActive),
    onTestTab: (active, wasActive) => { if (active) test.enter(); else if (wasActive) test.leave(); },
    onTabChanged: () => { settings.syncDirty(); test.syncPlacement(); },
    onLogsTab: () => logs.enter()
});
const logs = createLogs({active: () => dashboard.activeTab === "logs", showStatus: showTemporaryStatus});
const queue = createQueue({
    restarting: () => updater.restarting, showStatus: showTemporaryStatus,
    onSnapshot: reconnected => {
        cache.syncLive();
        test.syncControls();
        test.syncProgress();
        if (reconnected) cache.syncControls();
    },
    onCacheChanged: () => {
        cache.refresh();
        if (dashboard.activeTab === "test") test.refresh();
    },
    onDisconnect: () => {
        test.syncControls();
        test.syncProgress();
        cache.disconnect();
    }
});
const serverStatus = createServerStatus({
    restarting: () => updater.restarting,
    onOriginChanged: () => { tutorial.updateOrigin(); test.updateUrl(); }
});
const connection = new Connection({
    restarting: () => updater.restarting,
    onStatus: state => {
        const [message, kind] = ({
            connecting: ["● 연결 중...", "neutral"], open: ["● 실행 중", "success"],
            retrying: ["● 재연결 중...", "warning"], unavailable: ["● 응답 없음", "error"]
        })[state];
        setStatus(getInput("log-connection-status"), message, kind);
        getInput("connection-help").hidden = state !== "unavailable";
    },
    onOpen: () => {
        cache.refresh();
        if (dashboard.activeTab === "test") test.refresh();
        if (!settings.ready && !settings.busy) {
            settings.setBusy(true);
            settings.refresh().finally(() => settings.setBusy(false));
        }
    },
    onLog: event => logs.receive(event), onQueue: event => queue.receive(event),
    onDisconnect: () => queue.disconnect(),
    onPageHide: () => { queue.stopTimer(); serverStatus.stop(); },
    onPageShow: () => { queue.startTimer(); serverStatus.start(); }
});

const feedback = new StatusFeedback(element => {
    if (element.id === "save-status") settings.syncDirty();
});
function showTemporaryStatus(element, message, delay) {
    feedback.show(element, message, delay);
}
const settings = new SettingsManager({
    isTestTab: () => dashboard.activeTab === "test",
    resizePrompt: dashboard.resizePrompt,
    onBusyChanged: () => test.syncControls(),
    onConfigLoaded: () => {
        test.onSettingsLoaded();
        cache.updateMeter();
    },
    refreshCache: () => cache.refresh(),
    showStatus: showTemporaryStatus,
    revealInvalid: tab => {
        dashboard.select(tab);
        if (tab === "settings") {
            dashboard.setSettingsCollapsed("generation", false);
        }
    }
});
const updater = new Updater({
    canInstall: () => settings.ready && !settings.busy && settings.countChangedFields() === 0,
    setSettingsBusy: busy => settings.setBusy(busy),
    onRestart: () => {
        connection.close();
        test.syncControls();
        cache.syncControls();
        queue.syncControls();
    }
});
mountFrames();
mountFields();
const cache = createCacheManager({settings, feedback, showStatus: showTemporaryStatus,
    active: () => dashboard.activeTab === "cache", connected: () => queue.connected, queue: () => queue.snapshot,
    restarting: () => updater.restarting});
const test = createTestManager({settings, showStatus: showTemporaryStatus,
    active: () => dashboard.activeTab === "test", connected: () => queue.connected, queue: () => queue.snapshot,
    restarting: () => updater.restarting, imageOrigin: () => serverStatus.imageOrigin, selectTab: dashboard.select});

for (const id of ["image-dialog-favorite", "test-image-favorite"]) {
    getInput(id).appendChild(createCacheActionIcon("favorite"));
}
for (const prefix of ["cache", "test-cache"]) getInput(prefix + "-filter-favorite").prepend(createCacheActionIcon("favorite"));
initializeActionDialog();
initializeDialogDismissal();
initializeWeightCard("", () => settings.syncDirty());
initializeWeightCard("test-");
test.bind();
dashboard.bind();
settings.bind();
document.addEventListener("keydown", event => {
    if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "s") {
        event.preventDefault();
        if (document.querySelector("dialog[open]")) return;
        if (!getInput("save-button").closest(".save-actions").hidden && !getInput("save-button").disabled) settings.save();
    }
});
cache.bind();
logs.bind();
for (const [id, action] of [
    ["action-close", "close"],
    ["test-image-close", "close"],
    ["test-cache-refresh", "original"],
    ["test-cache-clear", "delete"],
    ["image-dialog-close", "close"],
    ["update-check", "original"],
    ["preset-create", "create"],
    ["preset-rename", "rename"],
    ["preset-delete", "delete"],
    ["image-regenerate-original", "original"],
    ["image-regenerate-current", "current"],
    ["image-delete", "delete"],
    ["refresh-cache", "original"],
    ["clear-cache", "delete"]
]) {
    getInput(id).prepend(createCacheActionIcon(action));
}
getInput("api-key-toggle").addEventListener("click", () => setApiKeyExpanded(getInput("api-key-fields").hidden));
getInput("save-api-key").addEventListener("click", () => saveApiKey(showTemporaryStatus));
queue.bind();
settings.setBusy(true);
settings.refresh().finally(() => settings.setBusy(false));
loadApiKeyStatus();
const tutorial = createTutorial({dashboard, settings, showTemporaryStatus, getImageOrigin: () => serverStatus.imageOrigin});
serverStatus.start();
getInput("update-check").addEventListener("click", () => updater.check());
getInput("update-install").addEventListener("click", () => updater.install());
updater.check();
connection.bind();
connection.connect();
