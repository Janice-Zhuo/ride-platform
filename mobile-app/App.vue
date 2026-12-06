<script>
export default {}
</script>

<style>
page {
  --ride-primary: #2345e6;
  --ride-primary-strong: #1937c8;
  --ride-on-primary: #ffffff;
  --ride-ink: #17234a;
  --ride-muted: #4f5d79;
  --ride-background: #f1f4fb;
  --ride-surface: #fcfdff;
  --ride-soft: #eef2ff;
  --ride-line: #dce4f3;
  --ride-active-line: #99adf6;
  --ride-tabbar-offset: env(safe-area-inset-bottom, 0px);
  --ride-tabbar-space: calc(84px + var(--ride-tabbar-offset));
  --ride-launch-background: #f4f6ff;
  background: var(--ride-background);
  color: var(--ride-ink);
}
.ride-tab-page { box-sizing: border-box; padding-bottom: var(--ride-tabbar-space); }
</style>
