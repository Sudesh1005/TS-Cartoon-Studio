import { createContext, useContext } from "react";
import type { Scene } from "@cartoon/schema";

/**
 * Lets a 3D view show a specific scene instead of the one being edited
 * (the export stage renders scenes in order while the editor stays put).
 */
export const SceneOverrideContext = createContext<Scene | null>(null);
export const useSceneOverride = () => useContext(SceneOverrideContext);
