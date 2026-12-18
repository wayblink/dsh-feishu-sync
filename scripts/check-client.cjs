#!/usr/bin/env node
/**
 * Load the browser half of this bundle in a stubbed host and fail loudly if it
 * throws. A syntax check is not enough: a client module that throws while it
 * registers is dropped silently, and the sidebar tab simply disappears.
 *
 * Usage: node scripts/check-client.cjs [zh|en]
 */
const path = require("node:path");

const CLIENT = path.join(__dirname, "..", "client.js");
const lang = process.argv[2] === "en" ? "en-US" : "zh-CN";

let registered = null;
global.window = { __ModuleLoader__: { load: (module) => { registered = module; } } };
Object.defineProperty(globalThis, "navigator", { value: { language: lang }, configurable: true });

require(CLIENT);
if (registered === null) throw new Error("client.js did not call __ModuleLoader__.load");
if (typeof registered.factory !== "function") throw new Error("module has no factory");

// Component bodies never run during registration, so a lazy stand-in is enough.
const fakeReact = new Proxy({}, { get: () => () => null });
const api = registered.factory((name) => (name === "react" ? fakeReact : require(name)));

const tabs = [];
const slots = [];
api.apply({
  effect(fn) {
    fn();
  },
  inject(_names, fn) {
    fn({ locale: null });
  },
  get() {
    return undefined;
  },
  slots: {
    inject(_key, fn) {
      fn();
    },
    register(definition) {
      slots.push(definition);
      return () => {};
    },
  },
  sidebarRightTabs: {
    register(definition) {
      tabs.push(definition);
      return () => {};
    },
  },
});

if (tabs.length !== 1) throw new Error(`expected 1 sidebar tab, registered ${tabs.length}`);
if (slots.length !== 1) throw new Error(`expected 1 slot, registered ${slots.length}`);

console.log(`ok  module id: ${registered.id}`);
console.log(`ok  tab: ${tabs[0].id} → ${tabs[0].title()}`);
console.log(`ok  guide: ${tabs[0].guide[0].title()}`);
console.log(`ok  slot: ${slots[0].name} / ${slots[0].key}`);
