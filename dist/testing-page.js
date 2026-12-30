/** Asserts that a `componentPage` session recorded zero browser or React errors. */
export function assertNoPageErrors(page) {
    if (page.errors.length > 0) {
        throw new Error(`unexpected browser/React errors: ${JSON.stringify(page.errors)}`);
    }
}
