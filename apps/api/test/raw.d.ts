/** A file read as text, which is what Vite makes of an import ending in `?raw`. */
declare module "*?raw" {
  const text: string;
  export default text;
}
