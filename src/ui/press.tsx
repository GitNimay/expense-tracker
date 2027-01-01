import { Pressable, type PressableProps, type StyleProp, type ViewStyle } from 'react-native';
import Animated, { useAnimatedStyle, useSharedValue, withSpring } from 'react-native-reanimated';

const AnimatedPressable = Animated.createAnimatedComponent(Pressable);
const TOUCH = { duration: 260, dampingRatio: 0.72 };
/** Everything that can be pressed gives a little under the finger and springs back, from wherever it is. */
export function Press({ style, sink = 0.96, dim = 0.7, ...rest }: Omit<PressableProps, 'style'> & { style?: StyleProp<ViewStyle>; /** Size when held. */ sink?: number; /** Opacity when held. */ dim?: number }) {
  const held = useSharedValue(0);
  const give = useAnimatedStyle(() => ({ opacity: 1 - held.value * (1 - dim), transform: [{ scale: 1 - held.value * (1 - sink) }] }));
  return <AnimatedPressable {...rest} onPressIn={() => { held.value = withSpring(1, TOUCH); }} onPressOut={() => { held.value = withSpring(0, TOUCH); }} style={[style, give]} />;
}
