/**
 * Weather for ground scenes that Foundry does not bring: a sandstorm and falling ash. They are added to Foundry's own list
 * (`CONFIG.weatherEffects`), so the GM picks them in the scene's configuration where rain and snow are, and they are made the
 * way Foundry's own are: a shader over the scene, drawn above the tokens, cut out under roofs by Foundry's weather layer.
 * Scenery only: no rule hangs on them.
 */

/** The two entries, given Foundry's effect class and the two shaders. Kept apart so the list can be checked without Foundry. */
export function weatherEntries({ effectClass, SandShader, AshShader, blendMode }) {
  return {
    sagaSandstorm: { id: "sagaSandstorm", label: "SAGA.Backdrop.weather.sandstorm", filter: { enabled: false },
      effects: [{ id: "sagaSandShader", effectClass, shaderClass: SandShader, blendMode,
        config: { tint: [1.0, 0.80, 0.56], direction: 0.14, intensity: 1, speed: 1, scale: 1 } }] },
    sagaAsh: { id: "sagaAsh", label: "SAGA.Backdrop.weather.ash", filter: { enabled: false },
      effects: [{ id: "sagaAshShader", effectClass, shaderClass: AshShader, blendMode,
        config: { tint: [0.80, 0.78, 0.76], intensity: 1, speed: 1, scale: 1 } }] }
  };
}

const NOISE = `
  float h21(vec2 p){ vec3 q = fract(vec3(p.xyx) * 0.1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
  float vn(vec2 p){ vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
    return mix(mix(h21(i), h21(i + vec2(1.0, 0.0)), f.x), mix(h21(i + vec2(0.0, 1.0)), h21(i + vec2(1.0, 1.0)), f.x), f.y); }
  float fbm(vec2 p){ float s = 0.0, a = 0.5; for ( int i = 0; i < 4; i++ ) { s += a * vn(p); p = p * 2.03 + vec2(17.3, 9.1); a *= 0.5; } return s; }
  mat2 turn(float a){ float c = cos(a), s = sin(a); return mat2(c, s, -s, c); }
`;

export function registerWeather() {
  const S = foundry.canvas.rendering.shaders, Base = S.AbstractWeatherShader;
  if ( !Base || !S.WeatherShaderEffect || !CONFIG.weatherEffects ) return;

  /** Sand driven nearly sideways: a warm haze that thickens and thins with the gusts, and grains streaking through it. */
  class SandShader extends Base {
    static get defaultUniforms() { return { ...super.defaultUniforms, direction: 0.14, intensity: 1 }; }
    static _createFragmentShader() {
      return `
      ${this.FRAGMENT_HEADER}
      uniform float direction;
      uniform float intensity;
      ${NOISE}
      void main() {
        ${this.COMPUTE_MASK}
        /* one unit is a thousand pixels of the map; x runs with the wind */
        vec2 p = turn(-direction) * (vUvs * 10.0);
        float t = time;
        /* gusts: broad fronts that travel with the wind */
        float gust = 0.45 + 0.75 * fbm(vec2(p.x * 0.35 - t * 0.55, p.y * 0.5 + t * 0.05));
        gust *= 0.85 + 0.3 * sin(t * 0.37) * sin(t * 0.23 + 1.7);
        /* the haze: dust in long rags, torn along the wind */
        float rags = fbm(vec2(p.x * 0.9 - t * 1.0, p.y * 2.6 + 0.3 * sin(p.x * 0.7 - t)));
        float fine = fbm(vec2(p.x * 2.6 - t * 3.4, p.y * 9.0));
        float haze = (0.16 + 1.25 * rags * rags + 0.22 * fine * rags) * gust;
        /* the grains: short streaks at several depths, the near ones longer and faster */
        float grains = 0.0;
        for ( int i = 0; i < 5; i++ ) {
          float f = float(i), near = 1.0 + f * 0.55;
          vec2 g = vec2(p.x * (15.0 / near) - t * (16.0 + f * 5.0), p.y * (300.0 / near) + f * 37.0 + 1.2 * sin(p.x * 0.9 + f + t * 0.3));
          float n = vn(g) * vn(g * vec2(0.37, 1.9) + 11.0);
          grains += smoothstep(0.58, 0.86, n) * (0.4 + 0.1 * f);
        }
        float sand = haze * 0.62 + grains * 0.19 * (0.3 + 0.7 * gust);
        vec3 col = tint * sand * intensity;
        col *= mix(vec3(1.0), vec3(1.08, 0.94, 0.78), rags);          /* thicker dust is redder */
        gl_FragColor = vec4(col, 1.0) * mask * alpha;
      }`;
    }
  }

  /** Ash coming down: few flakes, grey, slow, swaying and turning as they fall, in air that is a little dulled. */
  class AshShader extends Base {
    static get defaultUniforms() { return { ...super.defaultUniforms, intensity: 1 }; }
    static _createFragmentShader() {
      return `
      ${this.FRAGMENT_HEADER}
      uniform float intensity;
      ${NOISE}
      float flakes(vec2 uv, float layer) {
        vec2 id = floor(uv), f = fract(uv);
        float r = h21(id + layer * 17.0);
        if ( r > 0.48 ) return 0.0;                                   /* most of the air is empty */
        vec2 at = 0.25 + 0.5 * vec2(h21(id * 1.7 + layer), h21(id * 2.3 + layer + 5.0));
        vec2 d = f - at;
        float spin = time * (0.5 + 2.0 * h21(id + 9.0)) + r * 40.0;
        d = turn(spin * 0.4) * d;
        d.x *= 1.0 + 2.2 * abs(sin(spin));                            /* a flake seen flat, then edge on */
        d += 0.012 * vec2(vn(f * 9.0 + id), vn(f * 9.0 + id + 4.0));  /* a ragged outline */
        float size = 0.035 + 0.05 * h21(id + 3.0);
        return smoothstep(size, size * 0.45, length(d)) * (0.45 + 0.55 * h21(id + 21.0));
      }
      void main() {
        ${this.COMPUTE_MASK}
        vec2 p = vUvs * 10.0;
        float ash = 0.0;
        for ( int i = 0; i < 7; i++ ) {
          float f = float(i), cells = 3.2 + f * 1.9;                 /* far flakes are smaller and more */
          vec2 uv = p * cells;
          float fall = time * (0.24 - 0.022 * f) * cells * 0.33;       /* the near ones pass quicker */
          uv.y -= fall;
          uv.x += 0.35 * sin(time * 0.31 + f * 2.1 + uv.y * 0.6) + time * 0.02 * cells;
          ash += flakes(uv, f) * (1.0 - f * 0.085);
        }
        float pall = 0.035 + 0.03 * fbm(p * 0.7 + vec2(time * 0.02, -time * 0.03));
        gl_FragColor = vec4(tint * (ash * 0.62 + pall) * intensity, 1.0) * mask * alpha;
      }`;
    }
  }

  Object.assign(CONFIG.weatherEffects, weatherEntries({ effectClass: S.WeatherShaderEffect, SandShader, AshShader, blendMode: PIXI.BLEND_MODES.SCREEN }));
}
