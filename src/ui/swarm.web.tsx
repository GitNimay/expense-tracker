// The browser is only for checking the app on a PC. Skia has to be fetched there first: copy
// node_modules/canvaskit-wasm/bin/full/canvaskit.wasm to public/ once.
import { WithSkiaWeb } from '@shopify/react-native-skia/lib/module/web';
import type { ComponentType } from 'react';
import type { SwarmProps } from './swarm-canvas.tsx';

const load = () => import('./swarm-canvas.tsx').then((m) => ({ default: m.Swarm as ComponentType<object> }));
const opts = { locateFile: (file: string) => `/${file}` };
export const Swarm = (props: SwarmProps) => <WithSkiaWeb getComponent={load} opts={opts} componentProps={props} />;
