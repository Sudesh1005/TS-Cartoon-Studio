import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { useThree } from "@react-three/fiber";
import * as THREE from "three";
import { TransformControls, useHelper } from "@react-three/drei";
import type { CharacterState, SceneObject } from "@cartoon/schema";
import LookMaterial from "./LookMaterial";
import PropMesh from "./Props";
import { createInstance } from "../../lib/modelParts";
import { registerGroup, registerInstance, useRegistry } from "../../lib/animation/registry";
import { editTransform } from "../../lib/animation/edit";
import { getTexture } from "../../lib/textures";
import { useAssets } from "../../store/assets";
import { getGltf } from "../../lib/models";
import { useEditor } from "../../store/editor";
import { useObjects, useProject } from "../../store/project";

function Shape({ kind }: { kind: NonNullable<SceneObject["primitive"]> }) {
  switch (kind) {
    case "sphere":
      return <sphereGeometry args={[0.5, 32, 20]} />;
    case "cylinder":
      return <cylinderGeometry args={[0.5, 0.5, 1, 32]} />;
    case "cone":
      return <coneGeometry args={[0.5, 1, 32]} />;
    case "plane":
      return <planeGeometry args={[1, 1]} />;
    default:
      return <boxGeometry args={[1, 1, 1]} />;
  }
}

function ModelInstance({ objectId, assetId, character }: { objectId: string; assetId: string; character?: CharacterState }) {
  const invalidate = useThree((s) => s.invalidate);
  const reg = useRegistry();
  const textures = useAssets((s) => s.textures); // re-apply when a texture is added
  // Each placed object gets its own editable copy of the model.
  const inst = useMemo(() => {
    const g = getGltf(assetId);
    return g ? createInstance(g.scene, g.animations) : null;
  }, [assetId]);
  useEffect(() => () => inst?.dispose(), [inst]);
  // Layout effect: registered before the animation driver (a later sibling) runs its own layout effect.
  useLayoutEffect(() => {
    registerInstance(reg, objectId, inst);
    return () => registerInstance(reg, objectId, null);
  }, [reg, objectId, inst]);
  useLayoutEffect(() => {
    inst?.apply(character, getTexture);
    invalidate(); // the canvas only redraws on demand
  }, [inst, character, textures, invalidate]);
  return inst ? <primitive object={inst.root} /> : null;
}

function Node({
  obj,
  selected,
  register,
  readOnly,
}: {
  obj: SceneObject;
  selected: boolean;
  readOnly?: boolean;
  register: (id: string, g: THREE.Group | null) => void;
}) {
  const ref = useRef<THREE.Group>(null);
  useHelper(selected ? (ref as React.RefObject<THREE.Object3D>) : false, THREE.BoxHelper, "#ff8a3d");
  const select = useEditor((s) => s.select);
  const reg = useRegistry();

  return (
    <group
      ref={(g) => {
        ref.current = g;
        register(obj.id, g);
        registerGroup(reg, obj.id, g);
      }}
      userData={{ objectId: obj.id }}
      visible={obj.visible}
      position={obj.position}
      rotation={obj.rotation}
      scale={obj.scale}
      onClick={
        readOnly
          ? undefined
          : (e) => {
              e.stopPropagation();
              select(obj.id);
            }
      }
    >
      {obj.kind === "prop" && obj.prop ? (
        <PropMesh kind={obj.prop} color={obj.color} />
      ) : obj.kind === "model" && obj.assetId ? (
        <ModelInstance objectId={obj.id} assetId={obj.assetId} character={obj.character} />
      ) : (
        <mesh castShadow receiveShadow>
          <Shape kind={obj.primitive ?? "box"} />
          <LookMaterial color={obj.color} side={obj.primitive === "plane" ? THREE.DoubleSide : THREE.FrontSide} />
        </mesh>
      )}
    </group>
  );
}

/** readOnly: just show the scene (export stage): no selection, no gizmo. */
export default function SceneObjects({ readOnly = false }: { readOnly?: boolean }) {
  const objects = useObjects();
  const selectedId = useEditor((s) => s.selectedId);
  const mode = useEditor((s) => s.mode);
  const snap = useEditor((s) => s.snap);
  const markGizmoReleased = useEditor((s) => s.markGizmoReleased);
  const { beginLive, endLive } = useProject.getState();

  const groups = useRef(new Map<string, THREE.Group>());
  const [target, setTarget] = useState<THREE.Group | null>(null);

  const register = (id: string, g: THREE.Group | null) => {
    if (g) groups.current.set(id, g);
    else groups.current.delete(id);
  };

  // Attach the gizmo to the selected object's group (after it has mounted).
  const selectedExists = objects.some((o) => o.id === selectedId);
  // Derived at render time: right after a scene switch / delete / undo the old group
  // is already gone while `target` state still points at it.
  const attached = selectedExists ? target : null;
  useEffect(() => {
    setTarget(selectedId && selectedExists ? (groups.current.get(selectedId) ?? null) : null);
  }, [selectedId, selectedExists, objects.length]);

  return (
    <>
      {objects.map((o) => (
        <Node key={o.id} obj={o} selected={!readOnly && o.id === selectedId} register={register} readOnly={readOnly} />
      ))}

      {!readOnly && attached && selectedId && (
        <TransformControls
          object={attached}
          mode={mode}
          translationSnap={snap ? 0.5 : null}
          rotationSnap={snap ? Math.PI / 12 : null}
          scaleSnap={snap ? 0.1 : null}
          onMouseDown={beginLive}
          onMouseUp={() => {
            endLive();
            markGizmoReleased();
          }}
          onObjectChange={() => {
            editTransform(
              selectedId,
              {
                position: attached.position.toArray() as [number, number, number],
                rotation: [attached.rotation.x, attached.rotation.y, attached.rotation.z],
                scale: attached.scale.toArray() as [number, number, number],
              },
              { live: true },
            );
          }}
        />
      )}
    </>
  );
}
