<script setup>
defineOptions({ inheritAttrs: false });
defineProps({ open: Boolean });

function slide(el, done, opening) {
  if (window.matchMedia('(prefers-reduced-motion: reduce)').matches)
    return done();
  const end = Math.min(el.offsetHeight, window.innerHeight);
  const keys = [
    { height: '0px', opacity: 0, overflow: 'hidden' },
    { height: end + 'px', opacity: 1, overflow: 'hidden' },
  ];
  el.inert = !opening;
  const motion = el.animate(opening ? keys : keys.reverse(), {
    duration: 155,
    easing: 'ease-out',
  });
  motion.onfinish = done;
  motion.oncancel = done;
}
function enter(el, done) {
  slide(el, done, true);
}
function leave(el, done) {
  slide(el, done, false);
}
</script>

<template>
  <Transition
    :css="false"
    @enter="enter"
    @leave="leave"
  >
    <div
      v-if="open"
      v-bind="$attrs"
    >
      <slot />
    </div>
  </Transition>
</template>
