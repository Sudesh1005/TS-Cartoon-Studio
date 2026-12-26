import type { ThreeElements } from "@react-three/fiber";
import type { PropKind } from "@cartoon/schema";
import { toonGradient } from "../../lib/modelParts";

/** Cartoon-shaded material used by all built-in props. */
function M({ c, emissive }: { c: string; emissive?: string }) {
  return <meshToonMaterial color={c} gradientMap={toonGradient()} emissive={emissive ?? "#000000"} />;
}

type P = ThreeElements["mesh"] & { c: string; emissive?: string; children: React.ReactNode };
function Part({ c, emissive, children, ...rest }: P) {
  return (
    <mesh castShadow receiveShadow {...rest}>
      {children}
      <M c={c} emissive={emissive} />
    </mesh>
  );
}

/**
 * Procedural props. Each one is about 1-3 units in size with its base on y = 0.
 * `color` is the main color (leaves, walls, wood...). Move/scale them like any object.
 */
export default function PropMesh({ kind, color }: { kind: PropKind; color: string }) {
  switch (kind) {
    case "tree":
      return (
        <>
          <Part c="#7a5230" position={[0, 0.55, 0]}><cylinderGeometry args={[0.12, 0.17, 1.1, 10]} /></Part>
          <Part c={color} position={[0, 1.55, 0]}><sphereGeometry args={[0.75, 18, 14]} /></Part>
          <Part c={color} position={[0.35, 1.2, 0.2]}><sphereGeometry args={[0.45, 14, 10]} /></Part>
        </>
      );
    case "pine":
      return (
        <>
          <Part c="#6b4a2b" position={[0, 0.3, 0]}><cylinderGeometry args={[0.1, 0.14, 0.6, 8]} /></Part>
          <Part c={color} position={[0, 0.95, 0]}><coneGeometry args={[0.7, 1.0, 12]} /></Part>
          <Part c={color} position={[0, 1.55, 0]}><coneGeometry args={[0.55, 0.9, 12]} /></Part>
          <Part c={color} position={[0, 2.1, 0]}><coneGeometry args={[0.38, 0.8, 12]} /></Part>
        </>
      );
    case "bush":
      return (
        <>
          <Part c={color} position={[0, 0.3, 0]} scale={[1, 0.7, 1]}><sphereGeometry args={[0.5, 14, 10]} /></Part>
          <Part c={color} position={[0.4, 0.22, 0.1]} scale={[1, 0.7, 1]}><sphereGeometry args={[0.32, 12, 8]} /></Part>
        </>
      );
    case "rock":
      return (
        <Part c={color} position={[0, 0.25, 0]} scale={[1, 0.65, 0.85]}>
          <dodecahedronGeometry args={[0.5, 0]} />
        </Part>
      );
    case "house":
      return (
        <>
          <Part c={color} position={[0, 0.6, 0]}><boxGeometry args={[2, 1.2, 1.6]} /></Part>
          <Part c="#b5483a" position={[0, 1.55, 0]} rotation={[0, Math.PI / 4, 0]}>
            <cylinderGeometry args={[0, 1.55, 0.9, 4]} />
          </Part>
          <Part c="#5a3b25" position={[0, 0.45, 0.81]}><boxGeometry args={[0.4, 0.9, 0.05]} /></Part>
          <Part c="#bfe3f5" position={[-0.65, 0.7, 0.81]}><boxGeometry args={[0.4, 0.4, 0.05]} /></Part>
          <Part c="#bfe3f5" position={[0.65, 0.7, 0.81]}><boxGeometry args={[0.4, 0.4, 0.05]} /></Part>
        </>
      );
    case "building":
      return (
        <>
          <Part c={color} position={[0, 2, 0]}><boxGeometry args={[2, 4, 2]} /></Part>
          <Part c="#555b63" position={[0, 4.08, 0]}><boxGeometry args={[2.15, 0.16, 2.15]} /></Part>
          {[0.7, 1.7, 2.7, 3.5].map((y) =>
            [-0.55, 0.55].map((x) => (
              <Part key={`${y}${x}`} c="#bfe3f5" position={[x, y, 1.01]}><boxGeometry args={[0.55, 0.5, 0.04]} /></Part>
            )),
          )}
        </>
      );
    case "road":
      return (
        <>
          <Part c={color} position={[0, 0.02, 0]}><boxGeometry args={[2, 0.04, 6]} /></Part>
          {[-2.2, -0.7, 0.8, 2.3].map((z) => (
            <Part key={z} c="#f2f2f2" position={[0, 0.045, z]}><boxGeometry args={[0.12, 0.01, 0.7]} /></Part>
          ))}
        </>
      );
    case "lamp":
      return (
        <>
          <Part c="#3a3f45" position={[0, 1.1, 0]}><cylinderGeometry args={[0.05, 0.07, 2.2, 8]} /></Part>
          <Part c={color} emissive={color} position={[0, 2.3, 0]}><sphereGeometry args={[0.2, 14, 10]} /></Part>
        </>
      );
    case "bench":
      return (
        <>
          <Part c={color} position={[0, 0.45, 0]}><boxGeometry args={[1.5, 0.08, 0.5]} /></Part>
          <Part c={color} position={[0, 0.8, -0.22]}><boxGeometry args={[1.5, 0.4, 0.06]} /></Part>
          {[-0.65, 0.65].map((x) => (
            <Part key={x} c="#3a3f45" position={[x, 0.22, 0]}><boxGeometry args={[0.08, 0.44, 0.45]} /></Part>
          ))}
        </>
      );
    case "fence":
      return (
        <>
          {[-1.4, -0.7, 0, 0.7, 1.4].map((x) => (
            <Part key={x} c={color} position={[x, 0.45, 0]}><boxGeometry args={[0.1, 0.9, 0.1]} /></Part>
          ))}
          {[0.3, 0.65].map((y) => (
            <Part key={y} c={color} position={[0, y, 0]}><boxGeometry args={[2.9, 0.08, 0.06]} /></Part>
          ))}
        </>
      );
  }
}
