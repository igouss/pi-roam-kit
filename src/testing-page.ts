/** Asserts that a `componentPage` session recorded zero browser or React errors. */
export function assertNoPageErrors(page: { readonly errors: readonly unknown[] }): void {
  if (page.errors.length > 0) {
    throw new Error(`unexpected browser/React errors: ${JSON.stringify(page.errors)}`);
  }
}
