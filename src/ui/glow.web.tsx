// See swarm.web.tsx: in the browser Skia has to be fetched first.
import { WithSkiaWeb } from '@shopify/react-native-skia/lib/module/web';
import type { ComponentType } from 'react';
import type { GlowProps } from './glow-canvas.tsx';

const load = () => import('./glow-canvas.tsx').then((m) => ({ default: m.Glow as ComponentType<object> }));
const opts = { locateFile: (file: string) => `/${file}` };
export const Glow = (props: GlowProps) => <WithSkiaWeb getComponent={load} opts={opts} componentProps={props} />;
