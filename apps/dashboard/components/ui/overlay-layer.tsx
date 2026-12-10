"use client";

import { createContext, useContext } from "react";

/**
 * The z-index class popovers and menus open at. A full-screen layer above
 * the app (z-50) provides a higher one, so its menus open above it.
 */
export const OverlayLayer = createContext("z-50");

export const useOverlayLayer = () => useContext(OverlayLayer);
