// Worker 入口：scheduled 取数、render 出各 surface、event 处理生命周期。
import { refresh, syncInputs, getState, isStale } from "./store.js";
import { devicePanel } from "./ui/device.js";
import { settingsPanel } from "./ui/settings.js";
import { tray } from "./ui/tray.js";
import { notch } from "./ui/notch.js";
import { widget } from "./ui/widget.js";
import { invalidate, platform } from "./host.js";

/** 宿主当前请求的 surface；没请求的就不生成，省渲染树预算。 */
const requested = () => {
  try {
    if (typeof $metrix === "undefined" || typeof $metrix.outputs !== "function") return null;
    return $metrix.outputs();
  } catch {
    return null;
  }
};

export default {
  async scheduled(env) {
    syncInputs(env?.inputs);
    await refresh(env);
  },

  render(env) {
    syncInputs(env?.inputs);
    const { view } = getState();
    const outputs = requested();
    const families = outputs?.widget?.families;
    const out = {
      tray: tray(),
      // 设备屏跟随窗口尺寸（frameless 窗口可缩放），设置页固定宽度
      panel: view === "settings" ? settingsPanel() : devicePanel(env?.viewport),
    };
    if (!outputs || outputs.widget?.known !== false) {
      out.widget = families?.length ? widget(families) : widget();
    }
    // Linux 上宿主不显示刘海
    if (platform() !== "linux" && (!outputs || outputs.notch)) out.notch = notch();
    return out;
  },

  async event(name, payload) {
    const type = payload?.type;
    if (name === "lifecycle" && type === "expand" && isStale()) void refresh();
    if (name === "system" && type === "network.change") void refresh();
    if (name === "system" && type === "power.resume") void refresh();
    if (name === "outputs") invalidate();
  },
};
