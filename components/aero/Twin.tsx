"use client";
import {
  Canvas,
  useFrame,
  useThree,
  type ThreeEvent,
} from "@react-three/fiber";
import { OrbitControls } from "@react-three/drei";
import {
  Component,
  useEffect,
  useState,
  useMemo,
  useRef,
  type ReactNode,
  type CSSProperties,
} from "react";
import {
  Vector3,
  Color,
  Mesh,
  MeshStandardMaterial,
  type OrthographicCamera,
} from "three";
import {
  Box,
  Maximize2,
  Minimize2,
  RotateCcw,
  Minus,
  Plus,
} from "lucide-react";
import { deferContextLoss } from "./release";
import { buildAirframe, centers } from "./aircraft";
import { colors, type Tone } from "@/lib/analysis";
import { zones, names, type Zone, clamp } from "@/lib/types";

type Props = {
  temps: string[];
  tones: Tone[];
  select: (z: Zone) => void;
  active: Zone;
};
type SceneProps = Omit<Props, "temps"> & {
  top: boolean;
  zoom: number;
  reset: number;
  anchors: { current: (HTMLDivElement | null)[] };
};
const paint = (tone: Tone) => colors[tone];
function Tag({ zone, values }: { zone: Zone; values: Props }) {
  return (
    <button
      type="button"
      className={"pin " + (values.active === zone ? "picked" : "")}
      style={{ "--tint": paint(values.tones[zone]) } as CSSProperties}
      aria-label={"Inspect " + names[zone] + " cabin"}
      onClick={() => values.select(zone)}
    >
      <span>{names[zone]}</span>
      <strong>{values.temps[zone]}</strong>
      <i />
    </button>
  );
}
function Aircraft({ top, zoom, reset, anchors, ...props }: SceneProps) {
  const model = useMemo(() => buildAirframe(), []);
  const { camera, size, invalidate } = useThree();
  const cam = camera as OrthographicCamera;
  useEffect(() => {
    cam.position.set(
      ...((top ? [0, 34, 0.001] : [-7.8, 13.1, 24]) as [
        number,
        number,
        number,
      ]),
    );
    cam.lookAt(0, 0, 0);
    cam.updateProjectionMatrix();
    invalidate();
  }, [top, reset, cam, invalidate]);
  useEffect(() => {
    cam.zoom =
      Math.min(size.width / 29.5, size.height / (top ? 23.8 : 12.6)) * zoom;
    cam.updateProjectionMatrix();
    invalidate();
  }, [cam, size, zoom, top, invalidate]);
  const vector = useMemo(() => new Vector3(), []);
  useFrame(() => {
    zones.forEach((z) => {
      const element = anchors.current[z];
      if (!element) return;
      const p = vector.set(centers[z], 0.72, 0).project(camera);
      const x = ((1 + p.x) * size.width) / 2,
        y = ((1 - p.y) * size.height) / 2;
      element.style.transform = "translate3d(" + x + "px," + y + "px,0)";
      element.style.visibility =
        x < 30 || x > size.width - 30 || y < 40 ? "hidden" : "visible";
    });
  });
  const key = props.tones.join(",");
  useEffect(() => {
    model.children.forEach((child) => {
      if (!/^(area|seat)/.test(child.name)) return;
      const z = Number(child.name.at(-1)) as Zone,
        seat = child.name.startsWith("seat");
      const color = new Color(paint(props.tones[z]));
      const mat = (
        child as Mesh<import("three").BufferGeometry, MeshStandardMaterial>
      ).material;
      mat.color.copy(color).multiplyScalar(seat ? 0.44 : 0.81);
      mat.emissive.copy(color);
      mat.emissiveIntensity =
        (seat ? 0.08 : 0.22) + (props.active === z ? 0.1 : 0);
    });
    invalidate();
  }, [model, key, props.active, invalidate, props.tones]);
  useEffect(
    () => () => {
      model.children.forEach((child) => {
        const part = child as Mesh;
        part.geometry.dispose();
        (part.material as MeshStandardMaterial).dispose();
      });
    },
    [model],
  );
  function pick(e: ThreeEvent<MouseEvent>) {
    if (e.delta > 4) return;
    e.stopPropagation();
    const x = e.point.x;
    props.select(x < -2.85 ? 0 : x > 2.55 ? 2 : 1);
  }
  return (
    <>
      <hemisphereLight args={["#eef9ff", "#617799", 1.7]} />
      <directionalLight
        position={[-9, 14, 6]}
        color="#fff9ef"
        intensity={2.18}
      />
      <directionalLight
        position={[2, 10, -16]}
        color="#a9dcff"
        intensity={2.6}
      />
      <directionalLight
        position={[-5, 2, 15]}
        color="#bdcfff"
        intensity={0.55}
      />
      <primitive object={model} onClick={pick} />
      <OrbitControls
        makeDefault
        key={reset + "-" + top}
        enablePan={false}
        enableZoom={false}
        enabled={!top}
        minPolarAngle={0.4}
        maxPolarAngle={1.45}
        minAzimuthAngle={-1.16}
        maxAzimuthAngle={1.16}
        rotateSpeed={0.55}
        dampingFactor={0.12}
      />
    </>
  );
}
function Plan(props: Props & { zoom: number }) {
  return (
    <div className="plan" style={{ transform: "scale(" + props.zoom + ")" }}>
      <svg viewBox="0 0 900 350" aria-label="Cabin floor plan" role="img">
        <defs>
          <linearGradient id="skin" x1="0" x2="0" y1="0" y2="1">
            <stop stopColor="#7696ad" />
            <stop offset=".46" stopColor="#e3eff7" />
            <stop offset="1" stopColor="#7490ad" />
          </linearGradient>
        </defs>
        {[1, -1].map((dir) => (
          <g key={dir} transform={"translate(0 175) scale(1 " + dir + ")"}>
            <path
              d="M335 20 L515 164 L554 165 L482 21 M690 18 L810 85 L835 84 L784 12"
              fill="url(#skin)"
            />
            <path d="M510 160L529 143 L552 144 L555 164Z" fill="#3ee2c1" />
            <rect
              x="339"
              y="75"
              width="92"
              height="40"
              rx="15"
              fill="url(#skin)"
            />
            <rect x="342" y="76" width="10" height="38" rx="4" fill="#30536b" />
          </g>
        ))}
        <path
          d="M130 130 Q50 130 27 175 Q50 220 130 220 H685 Q745 220 877 175 Q745 130 685 130 Z"
          fill="url(#skin)"
        />
        <path
          d="M87 146 Q52 175 87 204 L110 207 Q87 175 110 143Z M740 175L850 168L876 175L850 182Z"
          fill="#172f4b"
        />
        {zones.map((z) => (
          <g
            key={z}
            onClick={() => props.select(z)}
            style={{ cursor: "pointer" }}
            transform={"translate(" + (146 + 196 * z) + " 136)"}
          >
            <rect width="192" height="78" rx="6" fill="#112238" />
            {Array.from({ length: 9 }, (_, i) => (
              <g key={i} fill={paint(props.tones[z])}>
                {[4, 15, 26, 44, 55, 66].map((y) => (
                  <rect
                    key={y}
                    x={4 + i * 21}
                    y={y}
                    width={16}
                    height="9"
                    rx="2"
                  />
                ))}
              </g>
            ))}
          </g>
        ))}
      </svg>
      {zones.map((z) => (
        <div
          key={z}
          style={{
            position: "absolute",
            top: "48%",
            left: 27 + z * 21.78 + "%",
          }}
        >
          <Tag zone={z} values={props} />
        </div>
      ))}
    </div>
  );
}
class Boundary extends Component<
  { children: ReactNode; failed: () => void },
  { broken: boolean }
> {
  state = { broken: false };
  static getDerivedStateFromError() {
    return { broken: true };
  }
  componentDidCatch() {
    this.props.failed();
  }
  render() {
    return this.state.broken ? null : this.props.children;
  }
}
export default function Twin(props: Props) {
  const [top, setTop] = useState(false),
    [flat, setFlat] = useState(false),
    [wide, setWide] = useState(false),
    [zoom, setZoom] = useState(1),
    [reset, setReset] = useState(0);
  const anchors = useRef<(HTMLDivElement | null)[]>([]);
  const viewport = useRef<HTMLDivElement>(null);
  // Temperature labels live in the DOM. Only zone colours, selection and
  // camera controls require new scene props, even on slow software WebGL.
  const {
    active,
    select,
    tones: [front, mid, rear],
  } = props;
  const scene = useMemo(
    () => (
      <Canvas
        orthographic
        camera={{
          position: [-7.8, 13.1, 24],
          near: 0.1,
          far: 90,
          zoom: 20,
        }}
        dpr={[1, 1.65]}
        gl={{
          alpha: true,
          antialias: true,
          powerPreference: "low-power",
        }}
        frameloop="demand"
        onCreated={({ gl }) => {
          deferContextLoss(gl);
          gl.domElement.addEventListener(
            "webglcontextlost",
            () => setFlat(true),
            { once: true },
          );
        }}
      >
        <Aircraft
          active={active}
          select={select}
          tones={[front, mid, rear]}
          reset={reset}
          anchors={anchors}
          zoom={zoom}
          top={top}
        />
      </Canvas>
    ),
    [active, select, front, mid, rear, reset, zoom, top],
  );
  useEffect(() => {
    const close = (e: KeyboardEvent) => {
      if (e.key === "Escape") setWide(false);
    };
    window.addEventListener("keydown", close);
    return () => window.removeEventListener("keydown", close);
  }, []);
  const view = (next: boolean) => {
    setTop(next);
    setZoom(1);
    setReset((i) => i + 1);
  };
  return (
    <div className={"twin liquid-glass" + (wide ? " wide" : "")} ref={viewport}>
      <div className="twinTop">
        <h2>
          <Box /> Cabin digital twin
        </h2>
        <div className="actions">
          {!flat ? (
            <div className="switch">
              <button className={!top ? "on" : ""} onClick={() => view(false)}>
                3D
              </button>
              <button className={top ? "on" : ""} onClick={() => view(true)}>
                Top
              </button>
            </div>
          ) : (
            <span className="tiny">2D fallback</span>
          )}
          <button
            aria-label={wide ? "Exit expanded view" : "Expand aircraft"}
            className="icon sm"
            onClick={() => setWide(!wide)}
          >
            {wide ? <Minimize2 /> : <Maximize2 />}
          </button>
        </div>
      </div>
      <div className="scene">
        {flat ? (
          <Plan {...props} zoom={zoom} />
        ) : (
          <Boundary failed={() => setFlat(true)}>
            {scene}
          </Boundary>
        )}
        {!flat &&
          zones.map((z) => (
            <div
              className="anchor"
              key={z}
              ref={(el) => {
                anchors.current[z] = el;
              }}
            >
              <Tag zone={z} values={props} />
            </div>
          ))}
      </div>
      <div className="twinFoot">
        <div className="legend">
          <span>
            <i />
            In range
          </span>
          <span>
            <i />
            Advisory
          </span>
          <span>
            <i />
            Alert
          </span>
        </div>
        <div className="actions">
          <div className="switch tools">
            <button
              aria-label="Zoom out"
              onClick={() => setZoom(clamp(zoom - 0.18, 0.64, 2))}
            >
              <Minus />
            </button>
            <button aria-label="Reset camera" onClick={() => view(false)}>
              <RotateCcw />
            </button>
            <button
              aria-label="Zoom in"
              onClick={() => setZoom(clamp(zoom + 0.18, 0.64, 2))}
            >
              <Plus />
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
