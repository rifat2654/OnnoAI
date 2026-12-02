declare module '@mdgate/mobi' {
  export function toMarkdown(bytes: Uint8Array): Promise<string>;
}
