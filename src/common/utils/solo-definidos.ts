/** Quita las propiedades `undefined`: así un DTO se puede pasar a `repository.update`. */
export function soloDefinidos<T extends object>(dto: T): Partial<T> {
  return Object.fromEntries(
    Object.entries(dto).filter(([, valor]) => valor !== undefined),
  ) as Partial<T>;
}
