import Module = require("node:module");

/**
 * pdf-parse carga `@napi-rs/canvas` (addon nativo) solo para dibujar páginas y para los
 * objetos `DOMMatrix`, `ImageData` y `Path2D`. Dentro de un worker_thread ese addon provoca un
 * fallo de segmentación (cierra todo el proceso) al terminar el hilo. Aquí se sustituye por
 * versiones mínimas suficientes para extraer texto (no se dibuja nada). Debe importarse antes
 * que `pdf-parse`.
 */
type Matriz6 = [number, number, number, number, number, number];

class DOMMatrixMinima {
  a = 1;
  b = 0;
  c = 0;
  d = 1;
  e = 0;
  f = 0;

  constructor(init?: ArrayLike<number> | string) {
    if (init && typeof init !== "string" && init.length >= 6) {
      const v = Array.from(init);
      if (v.length === 6) [this.a, this.b, this.c, this.d, this.e, this.f] = v;
      else [this.a, this.b, this.c, this.d, this.e, this.f] = [v[0], v[1], v[4], v[5], v[12], v[13]];
    }
  }

  private datos(): Matriz6 {
    return [this.a, this.b, this.c, this.d, this.e, this.f];
  }

  private fijar(m: Matriz6): this {
    [this.a, this.b, this.c, this.d, this.e, this.f] = m;
    return this;
  }

  private static producto(x: Matriz6, y: Matriz6): Matriz6 {
    return [
      x[0] * y[0] + x[2] * y[1],
      x[1] * y[0] + x[3] * y[1],
      x[0] * y[2] + x[2] * y[3],
      x[1] * y[2] + x[3] * y[3],
      x[0] * y[4] + x[2] * y[5] + x[4],
      x[1] * y[4] + x[3] * y[5] + x[5],
    ];
  }

  multiplySelf(o: DOMMatrixMinima): this {
    return this.fijar(DOMMatrixMinima.producto(this.datos(), o.datos()));
  }

  preMultiplySelf(o: DOMMatrixMinima): this {
    return this.fijar(DOMMatrixMinima.producto(o.datos(), this.datos()));
  }

  translate(tx = 0, ty = 0): DOMMatrixMinima {
    return new DOMMatrixMinima(this.datos()).multiplySelf(
      new DOMMatrixMinima([1, 0, 0, 1, tx, ty]),
    );
  }

  scale(sx = 1, sy = sx): DOMMatrixMinima {
    return new DOMMatrixMinima(this.datos()).multiplySelf(
      new DOMMatrixMinima([sx, 0, 0, sy, 0, 0]),
    );
  }

  invertSelf(): this {
    const det = this.a * this.d - this.b * this.c;
    if (!det) return this.fijar([NaN, NaN, NaN, NaN, NaN, NaN]);
    return this.fijar([
      this.d / det,
      -this.b / det,
      -this.c / det,
      this.a / det,
      (this.c * this.f - this.d * this.e) / det,
      (this.b * this.e - this.a * this.f) / det,
    ]);
  }

  transformPoint(p: { x?: number; y?: number } = {}): { x: number; y: number } {
    const x = p.x ?? 0;
    const y = p.y ?? 0;
    return { x: this.a * x + this.c * y + this.e, y: this.b * x + this.d * y + this.f };
  }
}

class ImageDataMinima {}
class Path2DMinima {}

interface ModuloInterno {
  _load: (peticion: string, ...resto: unknown[]) => unknown;
}
const interno = Module as unknown as ModuloInterno;
const cargaOriginal = interno._load;
interno._load = function (peticion: string, ...resto: unknown[]): unknown {
  if (peticion === "@napi-rs/canvas") {
    return {
      DOMMatrix: DOMMatrixMinima,
      ImageData: ImageDataMinima,
      Path2D: Path2DMinima,
    };
  }
  return cargaOriginal.call(this, peticion, ...resto);
};
