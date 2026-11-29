// One preact instance for everything. htm is bound to it here, so hooks always see the same preact.
import { h, render } from 'preact';
import htm from 'htm';
export const html = htm.bind(h);
export { render };
