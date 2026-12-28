import model from "./pattern-model.json";
import type { Analysis } from "./analysis";
type Node = number[] | [number, number, Node, Node];
function evaluate(node: Node, x: number[]): number[] {
  if (node.length === model.labels.length) return node as number[];
  const [col, cut, left, right] = node as [number, number, Node, Node];
  return evaluate(x[col] <= cut ? left : right, x);
}
export function classify(a: Analysis) {
  const points = a.items.slice(-61);
  if (
    points.length < 61 ||
    points.some(
      ({ point: p }, i) =>
        !p.probes[2] || !p.probes[3] || p.sec !== a.p.sec - 120 + 2 * i,
    )
  )
    return null;
  const rear = (i: number) =>
    (points[i].point.probes[2]!.temp + points[i].point.probes[3]!.temp) / 2;
  const [, , p, q] = a.p.probes;
  if (
    !p ||
    !q ||
    a.p.surface == null ||
    p.dew == null ||
    q.dew == null ||
    a.d.rhSplit
  )
    return null;
  const features = [
    (rear(60) - rear(0)) / 2,
    Math.abs(p.temp - q.temp),
    Math.abs(rear(60) - rear(59)),
    a.p.surface - Math.max(p.dew, q.dew),
    (p.hum + q.hum) / 2,
  ];
  const scores = model.labels.map(() => 0);
  for (const tree of model.trees)
    evaluate(tree as Node, features).forEach((n, i) => (scores[i] += n));
  return model.labels[scores.indexOf(Math.max(...scores))];
}
