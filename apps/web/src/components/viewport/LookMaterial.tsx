import type * as THREE from "three";
import { useActiveScene } from "../../store/project";
import { toonGradient } from "../../lib/modelParts";

/** Material of the built-in props, shapes and ground: toon in the cartoon look, PBR in the realistic look. */
export default function LookMaterial({ color, emissive, side }: { color: string; emissive?: string; side?: THREE.Side }) {
  const realistic = useActiveScene()?.look.style === "realistic";
  return realistic ? (
    <meshStandardMaterial color={color} emissive={emissive ?? "#000000"} roughness={0.8} metalness={0.02} side={side} />
  ) : (
    <meshToonMaterial color={color} gradientMap={toonGradient()} emissive={emissive ?? "#000000"} side={side} />
  );
}
