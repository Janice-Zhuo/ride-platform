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

/* #ifdef H5 */
@media (min-width: 800px) {
  html {
    --ride-preview-width: 430px;
    background: #e6ebf5;
  }

  uni-app {
    width: var(--ride-preview-width);
    min-height: 100dvh;
    margin-inline: auto;
    background: #f1f4fb;
    box-shadow: 0 0 40px rgba(39, 60, 114, 0.12);
  }

  uni-app [role="navigation"].ride-tabbar {
    max-width: calc(var(--ride-preview-width) - 28px);
  }

  uni-app .page .action-bar {
    inset-inline: max(0px, calc((100% - var(--ride-preview-width)) / 2));
  }
}
/* #endif */
</style>
