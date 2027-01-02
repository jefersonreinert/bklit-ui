/* eslint-disable */
/**
 * Generated `api` utility.
 *
 * THIS CODE IS AUTOMATICALLY GENERATED.
 *
 * To regenerate, run `npx convex dev`.
 * @module
 */

import type * as access from "../access.js";
import type * as ai from "../ai.js";
import type * as barcodes from "../barcodes.js";
import type * as categories from "../categories.js";
import type * as contracts from "../contracts.js";
import type * as cot from "../cot.js";
import type * as cotSync from "../cotSync.js";
import type * as crons from "../crons.js";
import type * as designs from "../designs.js";
import type * as eatrade from "../eatrade.js";
import type * as equipment from "../equipment.js";
import type * as files from "../files.js";
import type * as flyers from "../flyers.js";
import type * as greviews from "../greviews.js";
import type * as guardian from "../guardian.js";
import type * as guests from "../guests.js";
import type * as home from "../home.js";
import type * as hotkeys from "../hotkeys.js";
import type * as hr from "../hr.js";
import type * as http from "../http.js";
import type * as i18n from "../i18n.js";
import type * as ict from "../ict.js";
import type * as inv from "../inv.js";
import type * as inventory from "../inventory.js";
import type * as invoices from "../invoices.js";
import type * as invscan from "../invscan.js";
import type * as jarvis from "../jarvis.js";
import type * as journal from "../journal.js";
import type * as lib from "../lib.js";
import type * as lightspeed from "../lightspeed.js";
import type * as lightspeedops from "../lightspeedops.js";
import type * as loyalty from "../loyalty.js";
import type * as lsbackoffice from "../lsbackoffice.js";
import type * as lsbstaff from "../lsbstaff.js";
import type * as media from "../media.js";
import type * as metatrader from "../metatrader.js";
import type * as mtproto from "../mtproto.js";
import type * as notes from "../notes.js";
import type * as ohlc from "../ohlc.js";
import type * as ops from "../ops.js";
import type * as orders from "../orders.js";
import type * as payroll from "../payroll.js";
import type * as pinescripts from "../pinescripts.js";
import type * as pos from "../pos.js";
import type * as posapi from "../posapi.js";
import type * as recipes from "../recipes.js";
import type * as reservations from "../reservations.js";
import type * as rollout from "../rollout.js";
import type * as sales from "../sales.js";
import type * as shortcuts from "../shortcuts.js";
import type * as site from "../site.js";
import type * as sommelier from "../sommelier.js";
import type * as staff from "../staff.js";
import type * as stores from "../stores.js";
import type * as symbollogos from "../symbollogos.js";
import type * as tableo from "../tableo.js";
import type * as tbmirror from "../tbmirror.js";
import type * as team from "../team.js";
import type * as telegram from "../telegram.js";
import type * as tgmedia from "../tgmedia.js";
import type * as venues from "../venues.js";
import type * as vouchers from "../vouchers.js";
import type * as winemonitor from "../winemonitor.js";

import type {
  ApiFromModules,
  FilterApi,
  FunctionReference,
} from "convex/server";

declare const fullApi: ApiFromModules<{
  access: typeof access;
  ai: typeof ai;
  barcodes: typeof barcodes;
  categories: typeof categories;
  contracts: typeof contracts;
  cot: typeof cot;
  cotSync: typeof cotSync;
  crons: typeof crons;
  designs: typeof designs;
  eatrade: typeof eatrade;
  equipment: typeof equipment;
  files: typeof files;
  flyers: typeof flyers;
  greviews: typeof greviews;
  guardian: typeof guardian;
  guests: typeof guests;
  home: typeof home;
  hotkeys: typeof hotkeys;
  hr: typeof hr;
  http: typeof http;
  i18n: typeof i18n;
  ict: typeof ict;
  inv: typeof inv;
  inventory: typeof inventory;
  invoices: typeof invoices;
  invscan: typeof invscan;
  jarvis: typeof jarvis;
  journal: typeof journal;
  lib: typeof lib;
  lightspeed: typeof lightspeed;
  lightspeedops: typeof lightspeedops;
  loyalty: typeof loyalty;
  lsbackoffice: typeof lsbackoffice;
  lsbstaff: typeof lsbstaff;
  media: typeof media;
  metatrader: typeof metatrader;
  mtproto: typeof mtproto;
  notes: typeof notes;
  ohlc: typeof ohlc;
  ops: typeof ops;
  orders: typeof orders;
  payroll: typeof payroll;
  pinescripts: typeof pinescripts;
  pos: typeof pos;
  posapi: typeof posapi;
  recipes: typeof recipes;
  reservations: typeof reservations;
  rollout: typeof rollout;
  sales: typeof sales;
  shortcuts: typeof shortcuts;
  site: typeof site;
  sommelier: typeof sommelier;
  staff: typeof staff;
  stores: typeof stores;
  symbollogos: typeof symbollogos;
  tableo: typeof tableo;
  tbmirror: typeof tbmirror;
  team: typeof team;
  telegram: typeof telegram;
  tgmedia: typeof tgmedia;
  venues: typeof venues;
  vouchers: typeof vouchers;
  winemonitor: typeof winemonitor;
}>;

/**
 * A utility for referencing Convex functions in your app's public API.
 *
 * Usage:
 * ```js
 * const myFunctionReference = api.myModule.myFunction;
 * ```
 */
export declare const api: FilterApi<
  typeof fullApi,
  FunctionReference<any, "public">
>;

/**
 * A utility for referencing Convex functions in your app's internal API.
 *
 * Usage:
 * ```js
 * const myFunctionReference = internal.myModule.myFunction;
 * ```
 */
export declare const internal: FilterApi<
  typeof fullApi,
  FunctionReference<any, "internal">
>;

export declare const components: {};
