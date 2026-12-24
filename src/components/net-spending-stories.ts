// The seven weekday stories behind the net spending figure, indexed by getDay() (0 = Sunday).
// Each one is a function of time: it returns SVG markup for the line art and sets how every digit is posed.
// Origin is the digits' baseline; U is 1 at the 72px desktop size.
const { sin, cos, PI, abs, min, max, pow, exp } = Math;

export type Glyph = { ch: string; x: number; w: number };
export type Pose = [x: number, y: number, rotate: number, scaleX: number, scaleY: number];
// W: width, U: unit, L: ground line, CH: digit height, R: right edge of the number.
export type Size = { W: number; U: number; L: number; CH: number; R: number; glyphs: Glyph[] };
type Stage = Size & { end: number; poses: Pose[] };
type Story = { end: number; draw(t: number, s: Stage): string };

// Easing: progress of t from a to b, clamped to 0..1.
const c = (t: number, a: number, b: number) => min(1, max(0, (t - a) / (b - a)));
const e = (t: number, a: number, b: number) => {
  const x = c(t, a, b);
  return x * x * (3 - 2 * x);
};
const out = (t: number, a: number, b: number) => 1 - pow(1 - c(t, a, b), 3);
const arc = (t: number, a: number, b: number) => {
  const q = c(t, a, b);
  return 4 * q * (1 - q);
};
const back = (t: number, a: number, b: number) => {
  const q = c(t, a, b);
  return q <= 0 ? 0 : 1 + 2.4 * pow(q - 1, 3) + 1.4 * pow(q - 1, 2);
};
const mix = (a: number, b: number, k: number) => a + (b - a) * k;
// A damped wobble after an event at time a.
const ring = (t: number, a: number, f = 16, d = 5) => (t < a ? 0 : exp(-d * (t - a)) * sin(f * (t - a)));

// Classes are styled under .story-art in globals.css.
const p = (d: string, k: string, o = 1, x = "") => (o > 0 ? `<path d="${d}" class="${k}" ${o < 1 ? `style="opacity:${o}"` : ""} ${x}/>` : "");
const dot = (x: number, y: number, r: number, k = "f", o = 1) =>
  o > 0 && r > 0 ? `<circle cx="${x}" cy="${y}" r="${r}" class="${k}" ${o < 1 ? `style="opacity:${o}"` : ""}/>` : "";
const at = (x: number, y: number, r: number, s: number, k: string) => `<g transform="translate(${x} ${y}) rotate(${r}) scale(${s})">${k}</g>`;

// The ground: one line, drawn on from the left, lifted off to the right.
const ground = (s: Stage, t: number, f: (x: number) => number = () => 0) => {
  const a = s.W * e(t, s.end - 0.6, s.end - 0.05),
    b = s.W * e(t, 0, 0.65);
  if (b - a < 1) return "";
  let d = "";
  const n = 90;
  for (let i = 0; i <= n; i++) {
    const x = a + ((b - a) * i) / n;
    d += `${i ? "L" : "M"}${x.toFixed(1)} ${(s.L + f(x)).toFixed(2)}`;
  }
  return p(d, "a");
};
const show = (s: Stage, t: number, a: number) => e(t, a, a + 0.35) * (1 - e(t, s.end - 0.75, s.end - 0.4));
const pose = (s: Stage, i: number, x = 0, y = 0, r = 0, sx = 1, sy = 1) => {
  s.poses[i] = [x, y, r, sx, sy];
};
// One jump with a crouch before and a soft squash after: [y, scaleX, scaleY].
const jump = (t: number, a: number, h: number, d = 0.5) => {
  const w = 0.14,
    q = c(t, a, a + d),
    cr = arc(t, a - w, a + 0.05),
    ld = arc(t, a + d - 0.02, a + d + 0.24),
    v = q > 0 && q < 1 ? abs(1 - 2 * q) : 0;
  return [-h * 4 * q * (1 - q), 1 + 0.09 * cr + 0.1 * ld - 0.05 * v, 1 - 0.13 * cr - 0.14 * ld + 0.08 * v];
};
const cheer = (s: Stage, t: number, a: number, h: number) =>
  s.glyphs.forEach((_, i) => {
    const [y, sx, sy] = jump(t, a + i * 0.07, h, 0.46),
      o = s.poses[i];
    o[1] += y;
    o[3] *= sx;
    o[4] *= sy;
  });

export const STORIES: Story[] = [
  // Sunday: Cat and mouse
  {
    end: 6,
    draw(t, stage) {
      const { W, U, L } = stage,
        A = stage.glyphs,
        hole = W - 26 * U,
        run = (q: number) => mix(-30 * U, hole, c(q, 0.55, 2.75)),
        mx = run(t),
        cx = min(mix(-70 * U, hole - 34 * U, c(t, 1.0, 3.25)), hole - 34 * U),
        on = t > 1 && t < 3.25;
      A.forEach((a, i) => {
        const hit = 0.55 + (2.2 * (a.x + 30 * U)) / (hole + 30 * U),
          j = jump(t, hit - 0.2, 20 * U, 0.42),
          k = jump(t, hit + 0.42, 9 * U, 0.32);
        pose(stage, i, 0, j[0] + k[0], 5 * ring(t, hit + 0.2, 13, 5), j[1] * k[1], j[2] * k[2]);
      });
      let g = ground(stage, t);
      const o = show(stage, t, 0.3);
      g += p(`M${hole - 11 * U} ${L}V${L - 11 * U}A${11 * U} ${11 * U} 0 0 1 ${hole + 11 * U} ${L - 11 * U}V${L}`, "a", o);
      // mouse: body, ear, tail, quick feet
      const inHole = e(t, 2.65, 2.85),
        peek = e(t, 4.05, 4.3) * (1 - e(t, 5, 5.2)),
        ms = U * (1 - inHole * 0.99),
        b = abs(sin(t * 26)) * 2.4;
      const mouse = (w: number) =>
        p(`M-10-2Q-17 ${-1 + w * 0.5} -19 ${-6 + w}T-26 ${-9 + w}`, "b", 1, 'style="stroke-width:1.4"') +
        p("M-11 0Q-13-11-2-12Q7-12 17-3Q18 0 14 0Z", "f") +
        '<circle cx="1" cy="-12" r="4.6" class="f" style="stroke:var(--background);stroke-width:1.3"/><circle cx="9" cy="-6" r="1.2" class="bg"/>' +
        p("M-6 0V2M8 0V2", "b", 1, 'style="stroke-width:1.6"');
      if (t > 0.5 && inHole < 1) g += at(mx, L - 1 - b * U, -3 + 4 * sin(t * 26), ms, mouse(3 * sin(t * 22)));
      if (peek)
        g += `<g clip-path="url(#mouse-hole)"><g transform="translate(${hole + 16 * U - 15 * U * peek} ${L - 1}) scale(${-U} ${U})">${mouse(2 * sin(t * 5))}</g></g>`;
      // cat: a long back that gathers and stretches, then sits and waits
      const ph = t * 13,
        ga = on ? sin(ph) : 0,
        skid = arc(t, 3.1, 3.5),
        sit = e(t, 3.45, 3.85),
        leave = e(t, 5.15, 5.5);
      if (t > 1) {
        const st = 1 + 0.13 * ga + 0.1 * skid,
          y = on ? -3.5 * abs(cos(ph)) : 0,
          ta = sin(t * 3.2) * 6;
        const legs = on
          ? `M-13-9L${-17 - 7 * ga} 0M-10-9L${-9 - 8 * ga} 0M11-9L${13 + 8 * ga} 0M14-9L${18 + 6 * ga} 0`
          : `M-13-9L-14 0M-9-9L-8 0M12-9L12 0M16-9L17 0`;
        const body =
          p("M-16-10Q-18-20-8-20H8Q12-21 14-25L15-32L19-28H24L28-32L28.5-24Q29-17 23-16Q19-15 17-9Z", "a bg") +
          p(legs, "a") +
          p(`M-16-16Q-27-17-28-27Q-28-32-24-33`, "a") +
          dot(21.5, -23, 1.1, "f") +
          dot(26, -23, 1.1, "f");
        const seated =
          p("M-13 0Q-16-15-3-22L-2-34L2-30H8L12-34V-26Q12-19 7-17Q12-10 11 0Z", "a bg") +
          p(`M-13-1Q-24-2-24 ${-9 + ta * 0.4}Q-24-14 ${-19 + ta * 0.5}-15`, "a") +
          dot(3, -25, 1.1, "f") +
          dot(8.5, -25, 1.1, "f");
        const op = 1 - leave;
        if (sit < 1)
          g +=
            `<g style="opacity:${(1 - sit) * op}">` +
            at(cx, L + y * U, -4 * ga - 7 * skid, U, `<g transform="scale(${st} ${2 - st})">${body}</g>`) +
            "</g>";
        if (sit) g += `<g style="opacity:${sit * op}">` + at(cx, L, 0, U * (0.94 + 0.06 * back(t, 3.45, 3.9)), seated) + "</g>";
      }
      return `<clipPath id="mouse-hole"><rect x="${hole - 11 * U}" y="${L - 24 * U}" width="${22 * U}" height="${24 * U}"/></clipPath>` + g;
    },
  },
  // Monday: The first climb
  {
    end: 5.6,
    draw(t, stage) {
      const { W, R, U, L } = stage,
        A = stage.glyphs,
        xp = R + (W - R) * 0.52,
        k = e(t, 0.35, 2.35),
        up = back(t, 1.75, 2.7),
        x0 = mix(-60 * U, xp, k),
        H = mix(13, 62, up) * U * (1 - e(t, 4.75, 5.2)),
        s = mix(30, min(40, ((W - R) * 0.4) / U), up) * U;
      const f = (x: number) => {
        const d = abs(x - x0) / s,
          m = up;
        return -H * mix(exp(-d * d), max(0, 1 - d * 0.82 + 0.07 * sin((x / U) * 0.33) * (d < 1 ? d : 0)), m) * (d < 3 ? 1 : 0);
      };
      A.forEach((a, i) => {
        const y = f(a.x),
          r = ((f(a.x + 6 * U) - f(a.x - 6 * U)) / (12 * U)) * 38 * (1 - up);
        pose(stage, i, 0, min(0, y), r);
      });
      cheer(stage, t, 3.15, 15 * U);
      let g = ground(stage, t, f);
      const o = e(t, 2.5, 2.9) * (1 - e(t, 4.55, 4.8));
      g += p(
        `M${xp - s * 0.36} ${L - H * 0.67}L${xp - s * 0.17} ${L - H * 0.73}L${xp - s * 0.02} ${L - H * 0.6}L${xp + s * 0.16} ${L - H * 0.75}L${xp + s * 0.35} ${L - H * 0.68}`,
        "a",
        o,
      );
      g += p(
        `M${xp - s * 1.9} ${L}L${xp - s * 1.15} ${L - H * 0.36}L${xp - s * 0.86} ${L - H * 0.25}M${xp + s * 0.9} ${L - H * 0.27}L${xp + s * 1.2} ${L - H * 0.42}L${xp + s * 1.85} ${L}`,
        "c",
        o * 0.7,
      );
      const fl = back(t, 2.75, 3.1) * (1 - e(t, 4.45, 4.7));
      if (fl > 0) {
        const y = L - H,
          h = 22 * U * fl,
          w = 17 * U * e(t, 2.95, 3.25),
          z = (q: number) => 1.8 * U * sin(t * 8 - q * 3) * q;
        g +=
          p(`M${xp} ${y}V${y - h}`, "b") +
          `<path class="f" d="M${xp} ${y - h}Q${xp + w * 0.5} ${y - h + z(0.5)} ${xp + w} ${y - h + 5 * U + z(1)}Q${xp + w * 0.5} ${y - h + 7 * U + z(0.5)} ${xp} ${y - h + 10 * U}Z"/>`;
      }
      return g;
    },
  },
  // Tuesday: Kite fight
  {
    end: 6.2,
    draw(t, stage) {
      const { W, U, L, CH } = stage,
        A = stage.glyphs,
        poses = stage.poses,
        l = A.length - 1,
        hx = A[l].x + A[l].w * 0.3,
        cut = 3.15,
        o = 1 - e(t, 5.3, 5.7);
      const fly = (q: number) => {
        const k = e(q, 0.4, 1.7);
        return [
          mix(hx + 6 * U, W - 24 * U, k) + (9 * sin(q * 1.9) + 4 * sin(q * 3.3)) * U * k - 20 * U * arc(q, 2.6, 3.5),
          mix(-CH, -CH - 17 * U, k) + 8 * sin(q * 2.6 + 1) * U * k - 10 * U * arc(q, 2.7, 3.5),
        ];
      };
      const k = fly(t),
        tug = arc(t, 2.75, 3.35);
      A.forEach((a, i) => {
        const w = e(t, 0.6, 1.2) * (1 - e(t, 4.6, 5.2)),
          g = (3.2 + 1.6 * sin(t * 2.6 - i * 0.55)) * w;
        if (i === l) pose(stage, i, 3 * U * tug, -13 * U * tug, g + 9 * tug, 1, 1 + 0.05 * tug);
        else pose(stage, i, 0, 0, g);
      });
      cheer(stage, t, 3.55, 13 * U);
      const kite = (x: number, y: number, r: number, s: number, cls: string, wag: number) => {
        let tail = "M0 13";
        for (let i = 1; i <= 9; i++) tail += `L${((3.2 * sin(t * 7 - i * 0.9 + wag) * i) / 5).toFixed(2)} ${13 + i * 3.1}`;
        return at(
          x,
          y,
          r,
          s,
          p("M0-15L11-2L0 13L-11-2Z", cls) + p("M0-15V13M-11-2Q0-7 11-2", cls === "f" ? "a" : "c", 0.6) + p(tail, cls === "f" ? "b" : "a"),
        );
      };
      const str = (x1: number, y1: number, x2: number, y2: number, sag: number) =>
        `M${x1} ${y1}Q${(x1 + x2) / 2 + 4 * U} ${(y1 + y2) / 2 + sag} ${x2} ${y2}`;
      let g = ground(stage, t);
      for (let i = 0; i < 4; i++) {
        const q = (t * 0.55 + i * 0.27) % 1,
          x = mix(-40 * U, W, q),
          y = -CH * (0.25 + 0.33 * i) - 8 * U,
          w = 26 * U * sin(PI * q);
        g += p(`M${x} ${y}q${w * 0.5} ${-3 * U} ${w} 0`, "c", 0.8 * sin(PI * q) * e(t, 0.4, 0.9) * o);
      }
      const en = e(t, 1.7, 2.8),
        dr = max(0, t - cut),
        rx = mix(W + 40 * U, W - 92 * U, en) - 10 * U * dr + 7 * U * sin(dr * 5),
        ry = mix(-CH * 0.3, -CH - 31 * U, en) + 3 * U * sin(t * 2.2) * en - 6 * U * dr + 17 * U * dr * dr,
        ro = (1 - e(t, 4.5, 5.1)) * en;
      if (en > 0) {
        g += dr
          ? p(`M${rx} ${ry + 4 * U}q${-5 * U} ${10 * U} ${2 * U + 5 * U * sin(t * 6)} ${22 * U}`, "a", ro)
          : p(str(W - 3 * U, L, rx, ry, 4 * U), "a", ro * 0.8);
        g += `<g style="opacity:${ro}">` + kite(rx, ry, 14 * sin(t * 2) + (dr ? 95 * dr * e(dr, 0, 0.6) : 0), U * 0.86, "a bg", 1) + "</g>";
      }
      const po = poses[l],
        sx = hx + po[0],
        sy = -CH * 0.86 + po[1],
        ko = e(t, 0.35, 0.6) * o;
      g +=
        p(str(sx, sy, k[0], k[1], (13 - 12 * tug) * U), "b", ko * 0.75) +
        `<g style="opacity:${ko}">` +
        kite(k[0], k[1], 20 + 9 * sin(t * 2.6), U * mix(0.3, 1, back(t, 0.35, 0.8)), "f", 0) +
        "</g>";
      const sp = c(t, cut, cut + 0.3);
      if (sp > 0 && sp < 1)
        for (let i = 0; i < 6; i++) {
          const a = (i * PI) / 3,
            x = W - 72 * U,
            y = -CH - 9 * U;
          g += p(
            `M${x + cos(a) * (4 + 9 * sp) * U} ${y + sin(a) * (4 + 9 * sp) * U}L${x + cos(a) * (8 + 13 * sp) * U} ${y + sin(a) * (8 + 13 * sp) * U}`,
            "b",
            1 - sp,
          );
        }
      return g;
    },
  },
  // Wednesday: Over the ropes
  {
    end: 5.4,
    draw(t, stage) {
      const { W, U, L, CH } = stage,
        A = stage.glyphs,
        poses = stage.poses,
        l = A.length - 1,
        hit = 2.05,
        bx = A[l].x + A[l].w * 0.5 + 7 * U,
        sx = W - 16 * U,
        sw = e(t, 1.35, 1.8) * (1 - e(t, hit - 0.09, hit)),
        fo = out(t, hit - 0.05, hit + 0.16) * (1 - e(t, 2.9, 3.4)),
        r4 = 4.2 * U;
      A.forEach((a, i) => {
        if (i === l) {
          const tap = 2 * abs(sin(t * 8)) * (t > 0.7 && t < 1.35 ? U : 0);
          pose(stage, i, -3 * U * sw + 4 * U * fo, -tap * 0.4, -11 * sw + 12 * fo, 1, 1 - 0.05 * sw + 0.04 * fo);
        } else pose(stage, i, 0, 0, -3.5 * e(t, 1.2, 1.7) * (1 - e(t, hit, hit + 0.3)));
      });
      cheer(stage, t, 2.75, 17 * U);
      let g = ground(stage, t);
      const o = show(stage, t, 0.4);
      g += p(
        [-6, 0, 6].map((d) => `M${sx + d * U} ${L}V${L - 25 * U * back(t, 0.4, 0.8)}`).join("") + `M${sx - 7 * U} ${L - 26.5 * U}H${sx + 7 * U}`,
        "a",
        o,
      );
      // the bat hangs from the last digit
      const ang = 26 + 74 * sw - 128 * fo,
        px = bx + poses[l][0],
        py = -CH * 0.5 + poses[l][1];
      g += `<g style="opacity:${o}">` + at(px, py, ang, U, p("M0-8V4", "a") + p("M-3.5 4H3.5V25Q0 28-3.5 25Z", "a bg")) + "</g>";
      // ball: delivery, bounce, then a long clean hit
      const pit = mix(bx, sx, 0.42),
        cx = bx + 7 * U,
        cy = L - 15 * U,
        fx = (q: number) => mix(cx, W + 70 * U, c(q, hit, hit + 1.25)),
        fy = (q: number) => {
          const u = c(q, hit, hit + 1.25);
          return cy - u * 62 * U - 150 * U * u * (1 - u) * 0.55;
        };
      let x, y;
      if (t < 1.72) {
        const u = c(t, 1.2, 1.72);
        x = mix(sx - 9 * U, pit, u);
        y = mix(L - 31 * U, L - r4, u * u);
      } else if (t < hit) {
        const u = c(t, 1.72, hit);
        x = mix(pit, cx, u);
        y = mix(L - r4, cy, u) - 13 * U * 4 * u * (1 - u) * 0.5;
      } else {
        x = fx(t);
        y = fy(t);
      }
      if (t > 1.05) {
        if (t > hit) {
          let d = "";
          const n = 26,
            e1 = min(t, hit + 1.25);
          for (let i = 0; i <= n; i++) {
            const q = mix(max(hit, t - 1.5), e1, i / n);
            if (q >= hit) d += `${d ? "L" : "M"}${fx(q)} ${fy(q)}`;
          }
          g += p(d, "b", 0.55 * (1 - e(t, 3.2, 4)), `stroke-dasharray="1 ${6 * U}"`);
        }
        if (t < hit + 1.25) g += dot(x, y, r4 * e(t, 1.05, 1.2));
      }
      const im = c(t, hit, hit + 0.28);
      if (im > 0 && im < 1)
        for (const a of [-1.9, -1.2, -0.4, 0.4])
          g += p(
            `M${cx + cos(a) * (6 + 8 * im) * U} ${cy + sin(a) * (6 + 8 * im) * U}L${cx + cos(a) * (10 + 13 * im) * U} ${cy + sin(a) * (10 + 13 * im) * U}`,
            "b",
            1 - im,
          );
      const pd = c(t, 1.72, 2.1);
      if (pd > 0 && pd < 1)
        g += p(`M${pit - (3 + 7 * pd) * U} ${L - 2 * U}l${-4 * U} ${-3 * U}M${pit + (3 + 7 * pd) * U} ${L - 2 * U}l${4 * U} ${-3 * U}`, "a", 1 - pd);
      return g;
    },
  },
  // Thursday: Soft landing
  {
    end: 6.6,
    draw(t, stage) {
      const { W, R, U, L, CH } = stage,
        A = stage.glyphs,
        k = e(t, 0.2, 1.1) * (1 - e(t, 5.7, 6.2)),
        f = (x: number) => {
          const q = (x - W / 2) / (W / 2);
          return (q * q * 13 - 5) * U * k;
        },
        lx = R + (W - R) * 0.52,
        td = 3.1,
        gy = L + f(lx);
      A.forEach((a, i) => {
        let y = f(a.x),
          r = 0;
        const T0 = 0.8 + i * 0.13,
          per = 1.55;
        for (let n = 0; n < 3; n++) {
          const s = T0 + n * per;
          y -= (n === 2 ? 15 : 25 - (i % 3) * 4) * U * arc(t, s, s + per - 0.12);
          r += (i % 2 ? -1 : 1) * 7 * sin(PI * c(t, s, s + per - 0.12)) * (n % 2 ? -1 : 1);
        }
        pose(stage, i, 0, y, r);
      });
      let g = ground(stage, t, f);
      const o = show(stage, t, 0.5);
      for (const [u, w] of [
        [0.12, 15],
        [0.37, 9],
        [0.93, 12],
      ]) {
        const x = W * u,
          y = L + f(x);
        g += p(`M${x - w * U} ${y + 5 * U}q${w * U} ${5 * U} ${2 * w * U} 0`, "c", o);
      }
      const st = [
        [0.06, -1.35],
        [0.2, -1.7],
        [0.43, -1.45],
        [0.63, -1.75],
        [0.72, -1.05],
        [0.97, -1.5],
      ];
      st.forEach(([u, v], i) => {
        const s = (1.8 + 1.1 * sin(t * 3 + i * 2)) * U;
        g += p(`M${W * u - s} ${CH * v}h${2 * s}M${W * u} ${CH * v - s}v${2 * s}`, "c", o);
      });
      // fast in, slow down, touch, legs give a little
      const d = c(t, 0.7, td),
        h = pow(1 - d, 1.9) * (CH + 58 * U),
        y = gy - h,
        z = arc(t, td, td + 0.3) * 2.6 * U,
        lo = e(t, 0.7, 1.1) * (1 - e(t, 5.7, 6.1)),
        wob = 2.4 * sin(t * 3.1) * (1 - d);
      if (t < td) g += at(lx, y - 9 * U, wob, U, `<path class="f" d="M-4 0Q0 ${15 + 5 * sin(t * 41)} 4 0Z" style="opacity:${lo}"/>`);
      g +=
        `<g style="opacity:${lo}">` +
        at(lx, y, wob, U, p(`M-10-12L-19-1M10-12L19-1M-23-1H-15M15-1H23`, "a")) +
        at(
          lx,
          y + z,
          wob,
          U,
          p("M-13-12H13V-25H-13Z", "a bg") + p("M-7-25L-4-34H4L7-25", "a bg") + p("M0-34V-41M-13-18.5H13", "a") + dot(0, -42.5, 2),
        ) +
        "</g>";
      const q = c(t, td - 0.25, td + 1);
      if (q > 0 && q < 1)
        for (let i = 0; i < 8; i++) {
          const s = i % 2 ? 1 : -1,
            v = 0.5 + i * 0.11;
          g += dot(lx + s * (10 + 34 * q * v) * U, gy - 14 * U * 4 * q * (1 - q) * v, 1.5 * U, "f", 1 - q);
        }
      const fl = back(t, 3.7, 4.1) * (1 - e(t, 5.5, 5.8));
      if (fl > 0) {
        const x = min(lx + 33 * U, W - 14 * U),
          y0 = L + f(x);
        g += p(`M${x} ${y0}v${-20 * U * fl}h${11 * U * e(t, 3.95, 4.2)}v${7 * U}h${-11 * U * e(t, 3.95, 4.2)}`, "b");
      }
      return g;
    },
  },
  // Friday: Mixtape
  {
    end: 6.4,
    draw(t, stage) {
      const { W, R, U, L } = stage,
        A = stage.glyphs,
        pl = e(t, 1.15, 1.6) * (1 - e(t, 5, 5.5)),
        bpm = 2.05 * PI,
        w = min(92 * U, W - R - 14 * U),
        h = w * 0.62,
        x = W - w - 2 * U,
        y = L - h - 1.5 * U;
      const beat = (q: number) => pow(max(0, sin(q)), 2);
      A.forEach((a, i) => {
        const v = pl * (0.65 * beat(t * bpm - i * 0.75) + 0.35 * beat(t * bpm * 2 + i * 1.9)),
          dn = pl * beat(t * bpm + PI);
        pose(stage, i, 0, -5 * U * v, 3.2 * pl * sin((t * bpm) / 2 + (i % 2) * PI), 1 - 0.05 * v + 0.03 * dn, 1 + 0.2 * v - 0.05 * dn);
      });
      const f = (q: number) => {
        if (q > x - 6 * U) return 0;
        const n = min(1, q / (18 * U), (x - 6 * U - q) / (18 * U));
        return pl * n * (3 * sin(q / (9 * U) - t * 11) + 2.2 * sin(q / (4.6 * U) - t * 17) * beat(t * bpm)) * U;
      };
      let g = ground(stage, t, f);
      const o = show(stage, t, 0.45),
        s = back(t, 0.45, 0.95),
        r = h * 0.17,
        cy = y + h * 0.47,
        c1 = x + w * 0.3,
        c2 = x + w * 0.7,
        sp = -(t * 150 * pl) - 60 * e(t, 1, 1.6);
      const reel = (cx: number, rr: number) => {
          let k = "";
          for (let i = 0; i < 3; i++)
            k += `M${r * 0.3 * sin(i * 2.094)} ${-r * 0.3 * cos(i * 2.094)}L${r * 0.85 * sin(i * 2.094)} ${-r * 0.85 * cos(i * 2.094)}`;
          return (
            `<circle cx="${cx}" cy="${cy}" r="${rr}" class="c"/><circle cx="${cx}" cy="${cy}" r="${r}" class="b"/>` + at(cx, cy, sp, 1, p(k, "b"))
          );
        },
        pr = e(t, 1.2, 5.4);
      g +=
        `<g style="opacity:${o}" transform="translate(${x + w / 2} ${L}) scale(${0.8 + 0.2 * s}) translate(${-x - w / 2} ${-L + -1.5 * pl * beat(t * bpm) * U})"><rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${5 * U}" class="a bg"/>` +
        p(
          `M${x + w * 0.2} ${y + h}L${x + w * 0.26} ${y + h * 0.8}H${x + w * 0.74}L${x + w * 0.8} ${y + h}M${x + w * 0.1} ${y + h * 0.17}H${x + w * 0.62}`,
          "a",
        ) +
        reel(c1, r * mix(1.6, 1.15, pr)) +
        reel(c2, r * mix(1.15, 1.6, pr)) +
        "</g>";
      for (let i = 0; i < 4; i++) {
        const q = (t - 1.7 - i * 0.8) / 1.7;
        if (q > 0 && q < 1) {
          const nx = x + w * (0.2 + 0.2 * i) + 6 * U * sin(q * 7),
            ny = y - 4 * U - 34 * U * q;
          g += at(
            nx,
            ny,
            10 * sin(q * 6),
            U * 0.9,
            p(i % 2 ? "M3 0V-13L12-15V-2" : "M3 0V-13Q9-12 8-6", "b", sin(PI * q)) +
              `<ellipse cx="0" cy="0" rx="3.4" ry="2.6" class="f" style="opacity:${sin(PI * q)}"/>` +
              (i % 2 ? `<ellipse cx="9" cy="-2" rx="3.4" ry="2.6" class="f" style="opacity:${sin(PI * q)}"/>` : ""),
          );
        }
      }
      return g;
    },
  },
  // Saturday: Heads up
  {
    end: 6.2,
    draw(t, stage) {
      const { W, U, L, CH } = stage,
        A = stage.glyphs,
        D = A.map((a, i) => i).filter((i) => A[i].ch !== ","),
        r = 6 * U,
        gap = 0.36,
        t0 = 1,
        top = -CH - r - 1 * U,
        gx = W - 40 * U,
        gh = 40 * U,
        last = t0 + (D.length - 1) * gap,
        goal = last + 0.62;
      const n = e(t, 0.35, 0.8) * (1 - e(t, 5.45, 5.8));
      A.forEach((a, i) => {
        const k = D.indexOf(i);
        if (k < 0) return pose(stage, i);
        const h = t0 + k * gap,
          fin = k === D.length - 1,
          j = jump(t, h - 0.14, (fin ? 13 : 8) * U, 0.3);
        pose(stage, i, 0, j[0], fin ? -9 * arc(t, h - 0.3, h) + 15 * arc(t, h - 0.02, h + 0.35) : 4 * ring(t, h, 15, 6), j[1], j[2]);
      });
      const pk = D.map((i, k) => [A[i].x, top - (k === D.length - 1 ? 13 : 8) * U]);
      let x, y;
      if (t < t0) {
        const u = c(t, 0.45, t0);
        x = pk[0][0] - 10 * U * (1 - u);
        y = mix(-CH - 62 * U, pk[0][1], u * u);
      } else if (t < last) {
        const u = (t - t0) / gap,
          k = min(D.length - 2, u | 0),
          v = u - k;
        x = mix(pk[k][0], pk[k + 1][0], v);
        y = mix(pk[k][1], pk[k + 1][1], v) - 21 * U * 4 * v * (1 - v);
      } else if (t < goal) {
        const v = c(t, last, goal);
        x = mix(pk[D.length - 1][0], gx + 24 * U, v);
        y = mix(pk[D.length - 1][1], L - gh * 0.55, v * v) - 15 * U * 4 * v * (1 - v);
      } else {
        const q = t - goal,
          b1 = 0.33;
        x = gx + 24 * U - 5 * U * out(q, 0, 0.5);
        y = q < b1 ? mix(L - gh * 0.55, L - r, pow(q / b1, 2)) : L - r - 8 * U * arc(q, b1, b1 + 0.34) - 2.5 * U * arc(q, b1 + 0.34, b1 + 0.56);
      }
      cheer(stage, t, goal + 0.12, 16 * U);
      let g = ground(stage, t);
      const bu = t < goal ? 0 : 9 * exp(-3.2 * (t - goal)) * cos(11 * (t - goal)) * U,
        Y = (u: number) => L - gh * u,
        m = (u: number, v: number) => {
          const w = sin(PI * min(1, u * 0.9 + 0.1)) * sin(PI * v);
          return [gx + (4 + 30 * u) * U + bu * w * 1.5, Y(v) + 6 * u * v * U];
        };
      let net = "";
      for (let i = 0; i <= 5; i++) {
        for (let k = 0; k <= 6; k++) {
          const q = m(i / 5, k / 6);
          net += `${k ? "L" : "M"}${q[0].toFixed(1)} ${q[1].toFixed(1)}`;
        }
      }
      for (let k = 1; k <= 5; k++) {
        for (let i = 0; i <= 5; i++) {
          const q = m(i / 5, k / 6);
          net += `${i ? "L" : "M"}${q[0].toFixed(1)} ${q[1].toFixed(1)}`;
        }
      }
      g += p(net, "c", n * 0.75) + p(`M${gx} ${L}V${L - gh * back(t, 0.35, 0.8)}L${gx + 34 * U} ${L - gh * back(t, 0.35, 0.8) + 6 * U}V${L}`, "a", n);
      const bo = e(t, 0.45, 0.6) * (1 - e(t, 5.3, 5.6)),
        rot = t < goal ? t * 420 : goal * 420 + 90 * out(t, goal, goal + 1);
      if (bo)
        g +=
          `<g style="opacity:${bo}">` +
          at(
            x,
            y,
            rot,
            U,
            `<circle r="6" class="b bg"/>` +
              p("M0-2.600L2.500-.8L1.500 2.100H-1.500L-2.500-.8Z", "f") +
              p(
                "M0-2.600V-6M2.500-.8L5.700-1.800M1.500 2.100L3.5 4.900M-1.500 2.100L-3.5 4.900M-2.500-.8L-5.700-1.800",
                "b",
                1,
                'style="stroke-width:1"',
              ),
          ) +
          "</g>";
      return g;
    },
  },
];

export function frame(day: number, t: number, size: Size) {
  const { end, draw } = STORIES[day];
  const s: Stage = { ...size, end, poses: size.glyphs.map(() => [0, 0, 0, 1, 1]) };
  return { art: draw(t, s), poses: s.poses };
}
