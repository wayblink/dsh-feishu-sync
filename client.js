/**
 * feishu-sync — browser half.
 *
 * Two screens inside one sidebar tab: a monitored-group list, and a chat-style
 * transcript for the group that was opened. Links are clickable, images open a
 * full-screen viewer, and names come from the host's open_id → name table.
 *
 * Styling uses one component-local <style> block (removed with the component)
 * plus the host's --dsw-alias-* tokens, so light and dark themes both follow.
 */

window.__ModuleLoader__.load({
  id: "dsh-feishu-sync",
  factory(require) {
    const React = require("react");
    const h = React.createElement;

    const TAB_ID = "feishu-sync";
    const PAGE_SIZE = 30;
    const GROUP_MS = 5 * 60 * 1000;
    const DIVIDER_MS = 10 * 60 * 1000;
    const LINK_COLOR = "#3b82f6";

    const T = {
      text: "var(--dsw-alias-label-primary, currentColor)",
      text2: "var(--dsw-alias-label-secondary, color-mix(in srgb, currentColor 70%, transparent))",
      text3: "var(--dsw-alias-label-tertiary, color-mix(in srgb, currentColor 52%, transparent))",
      base: "var(--dsw-alias-bg-base, transparent)",
      layer1: "var(--dsw-alias-bg-layer-1, color-mix(in srgb, currentColor 4%, transparent))",
      layer2: "var(--dsw-alias-bg-layer-2, color-mix(in srgb, currentColor 7%, transparent))",
      border1: "var(--dsw-alias-border-l1, color-mix(in srgb, currentColor 10%, transparent))",
      border2: "var(--dsw-alias-border-l2, color-mix(in srgb, currentColor 16%, transparent))",
      border3: "var(--dsw-alias-border-l3, color-mix(in srgb, currentColor 26%, transparent))",
      hover: "var(--dsw-alias-interactive-bg-hover, color-mix(in srgb, currentColor 7%, transparent))",
      accent: "var(--dsw-alias-brand-primary, currentColor)",
      danger: "var(--dsw-alias-state-error-primary, color-mix(in srgb, currentColor 80%, transparent))",
    };

    /** Theme tokens are forwarded as local CSS variables for the stylesheet below. */
    const ROOT_VARS = {
      "--fsx-text": T.text,
      "--fsx-text2": T.text2,
      "--fsx-text3": T.text3,
      "--fsx-border1": T.border1,
      "--fsx-border2": T.border2,
      "--fsx-border3": T.border3,
      "--fsx-hover": T.hover,
      "--fsx-layer1": T.layer1,
      "--fsx-layer2": T.layer2,
      "--fsx-accent": "var(--dsw-alias-brand-primary, #4a7cff)",
      "--fsx-focus-ring": "color-mix(in srgb, var(--dsw-alias-brand-primary, #4a7cff) 16%, transparent)",
      "--fsx-bubble-self": "color-mix(in srgb, var(--dsw-alias-brand-primary, #4a7cff) 13%, transparent)",
      "--fsx-bubble-self-border": "color-mix(in srgb, var(--dsw-alias-brand-primary, #4a7cff) 26%, transparent)",
      "--fsx-scroll-thumb": "color-mix(in srgb, currentColor 16%, transparent)",
      "--fsx-card": "var(--dsw-alias-card-fill, transparent)",
      "--fsx-modal-bg": "var(--dsw-alias-bg-base, Canvas)",
      "--fsx-danger": T.danger,
    };

    const CSS = `
.fsx-root{display:flex;flex-direction:column;height:100%;min-height:0;font-size:12px;color:var(--fsx-text);
  -webkit-font-smoothing:antialiased;overflow:hidden;}
.fsx-root *{box-sizing:border-box;}

/* Content column: like the Better Sidebar cards, keep lines readable instead of
   stretching a single row across a wide sidebar. */
.fsx-frame{display:flex;flex-direction:column;height:100%;min-height:0;width:100%;max-width:760px;
  margin:0 auto;padding:0 16px;}

/* ---------- header ---------- */
.fsx-header{display:flex;align-items:center;gap:10px;padding:20px 0 12px;flex:0 0 auto;}
.fsx-header-main{display:flex;flex-direction:column;gap:2px;min-width:0;flex:1 1 auto;}
.fsx-title{font-size:13.5px;font-weight:600;letter-spacing:.15px;line-height:1.25;
  overflow:hidden;text-overflow:ellipsis;white-space:nowrap;}
.fsx-sub{font-size:10.5px;color:var(--fsx-text3);line-height:1.3;
  overflow:hidden;text-overflow:ellipsis;white-space:nowrap;}

/* ---------- buttons ---------- */
.fsx-btn{appearance:none;border:1px solid var(--fsx-border2);background:transparent;color:var(--fsx-text2);
  font-size:11px;font-weight:500;padding:5px 11px;border-radius:7px;cursor:pointer;white-space:nowrap;
  transition:background .15s ease,color .15s ease,border-color .15s ease,opacity .15s ease;}
.fsx-btn:hover:not(:disabled){background:var(--fsx-hover);color:var(--fsx-text);border-color:var(--fsx-border3);}
.fsx-btn:active:not(:disabled){transform:translateY(.5px);}
.fsx-btn:disabled{opacity:.45;cursor:default;}
.fsx-btn-primary{background:var(--fsx-accent);border-color:transparent;color:#fff;box-shadow:0 1px 2px rgba(0,0,0,.12);}
.fsx-btn-primary:hover:not(:disabled){background:var(--fsx-accent);color:#fff;filter:brightness(1.06);}
.fsx-btn-primary:disabled{background:var(--fsx-accent);color:#fff;}
.fsx-icon-btn{appearance:none;border:none;background:transparent;color:var(--fsx-text2);
  width:26px;height:26px;padding:0;border-radius:7px;cursor:pointer;display:flex;align-items:center;
  justify-content:center;font-size:15px;line-height:1;transition:background .15s ease,color .15s ease;}
.fsx-icon-btn:hover{background:var(--fsx-hover);color:var(--fsx-text);}

/* ---------- search ---------- */
.fsx-search{display:flex;gap:7px;padding:0 0 10px;flex:0 0 auto;}
.fsx-input{flex:1 1 auto;min-width:0;font:inherit;font-size:12px;padding:7px 11px;border-radius:8px;
  border:1px solid var(--fsx-border2);background:transparent;color:var(--fsx-text);outline:none;
  transition:border-color .15s ease,box-shadow .15s ease;}
.fsx-input::placeholder{color:var(--fsx-text3);}
.fsx-input:focus{border-color:var(--fsx-accent);box-shadow:0 0 0 3px var(--fsx-focus-ring);}

/* ---------- group cards ---------- */
.fsx-list{flex:1 1 auto;min-height:0;overflow-y:auto;padding:2px 0 10px;
  display:grid;grid-template-columns:repeat(auto-fill,minmax(258px,1fr));gap:9px;align-content:start;}
.fsx-list::-webkit-scrollbar,.fsx-scroll::-webkit-scrollbar{width:8px;height:8px;}
.fsx-list::-webkit-scrollbar-thumb,.fsx-scroll::-webkit-scrollbar-thumb{background:var(--fsx-scroll-thumb);border-radius:999px;}
.fsx-list::-webkit-scrollbar-track,.fsx-scroll::-webkit-scrollbar-track{background:transparent;}
.fsx-card{position:relative;display:flex;align-items:center;gap:11px;padding:12px 13px;min-width:0;
  border:1px solid var(--fsx-border1);border-radius:11px;background:var(--fsx-card);cursor:pointer;
  transition:background .15s ease,border-color .15s ease,box-shadow .15s ease;}
.fsx-card:hover{background:var(--fsx-hover);border-color:var(--fsx-border2);
  box-shadow:0 2px 10px color-mix(in srgb,currentColor 6%,transparent);}
.fsx-card:focus-visible{outline:none;border-color:var(--fsx-accent);box-shadow:0 0 0 3px var(--fsx-focus-ring);}
.fsx-avatar{border-radius:9px;display:flex;align-items:center;justify-content:center;color:#fff;
  font-weight:600;flex:0 0 auto;user-select:none;letter-spacing:.2px;}
.fsx-card-main{display:flex;flex-direction:column;gap:3px;min-width:0;flex:1 1 auto;}
.fsx-card-title{font-size:12.5px;font-weight:600;line-height:1.35;
  overflow:hidden;text-overflow:ellipsis;white-space:nowrap;}
.fsx-card-sub{font-size:10.5px;color:var(--fsx-text3);line-height:1.35;
  overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-variant-numeric:tabular-nums;}
.fsx-chevron{color:var(--fsx-text3);font-size:15px;line-height:1;opacity:.55;flex:0 0 auto;
  transition:opacity .15s ease,transform .15s ease;}
.fsx-card:hover .fsx-chevron{opacity:.9;}
.fsx-card-actions{position:absolute;top:7px;right:7px;display:flex;gap:4px;opacity:0;
  transition:opacity .15s ease;}
.fsx-card:hover .fsx-card-actions,.fsx-card-actions:focus-within{opacity:1;}
.fsx-card:hover .fsx-chevron{opacity:0;}
.fsx-card-add{justify-content:center;gap:7px;border-style:dashed;border-color:var(--fsx-border2);
  background:transparent;color:var(--fsx-text3);min-height:66px;font-size:12px;font-weight:500;}
.fsx-card-add:hover{border-color:var(--fsx-border3);background:var(--fsx-layer1);color:var(--fsx-text2);}
.fsx-card-add-icon{font-size:15px;line-height:1;opacity:.75;}
.fsx-card-add-sub{font-size:10.5px;font-weight:400;color:var(--fsx-text3);opacity:.85;}
.fsx-mini{appearance:none;border:1px solid var(--fsx-border2);background:var(--fsx-card);color:var(--fsx-text3);
  font-size:10px;padding:2px 7px;border-radius:6px;cursor:pointer;white-space:nowrap;}
.fsx-mini:hover{color:var(--fsx-text);border-color:var(--fsx-border3);}
.fsx-mini-danger{color:var(--fsx-danger);border-color:color-mix(in srgb,var(--fsx-danger) 38%,transparent);}
.fsx-mini-danger:hover{color:var(--fsx-danger);background:color-mix(in srgb,var(--fsx-danger) 9%,transparent);}

/* ---------- empty / add ---------- */
.fsx-empty{grid-column:1/-1;display:flex;flex-direction:column;align-items:center;text-align:center;gap:9px;
  padding:30px 14px 20px;color:var(--fsx-text3);line-height:1.6;}
.fsx-empty-title{font-size:13px;font-weight:600;color:var(--fsx-text2);}
.fsx-empty-text{font-size:11px;max-width:270px;}
.fsx-addbox{grid-column:1/-1;margin:0;padding:12px;border:1px solid var(--fsx-border1);border-radius:11px;
  background:var(--fsx-card);display:flex;flex-direction:column;gap:9px;}
.fsx-addrow{display:flex;gap:8px;align-items:center;}
.fsx-hint{font-size:10.5px;color:var(--fsx-text3);line-height:1.5;}

/* ---------- bot group picker ---------- */
.fsx-pick{display:flex;flex-direction:column;gap:6px;}
.fsx-pick-head{display:flex;align-items:center;justify-content:space-between;gap:8px;}
.fsx-cands{display:flex;flex-direction:column;gap:5px;max-height:150px;overflow-y:auto;padding-right:2px;}
.fsx-cand{display:flex;align-items:center;gap:8px;width:100%;padding:6px 9px;border:1px solid var(--fsx-border1);
  border-radius:8px;background:transparent;color:var(--fsx-text);font:inherit;font-size:11.5px;text-align:left;cursor:pointer;}
.fsx-cand:hover:not(:disabled){background:var(--fsx-hover);border-color:var(--fsx-border3);}
.fsx-cand-active{border-color:var(--fsx-accent);}
.fsx-cand:disabled{opacity:.5;cursor:default;}
.fsx-cand-name{flex:1 1 auto;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;}
.fsx-cand-state{flex:0 0 auto;font-size:10px;color:var(--fsx-text3);}
.fsx-link-btn{appearance:none;border:none;background:none;padding:0;color:var(--fsx-accent);font:inherit;
  font-size:10.5px;line-height:1.5;cursor:pointer;text-align:left;text-decoration:underline;text-underline-offset:2px;}
.fsx-link-btn:hover{filter:brightness(1.1);}
.fsx-link-btn:disabled{opacity:.5;cursor:default;}
.fsx-manual{display:flex;flex-direction:column;gap:8px;align-items:flex-start;}

/* ---------- usage guide ---------- */
.fsx-guide{flex:1 1 auto;min-height:0;overflow-y:auto;padding:2px 0 20px;}
.fsx-guide-lead{font-size:11.5px;line-height:1.7;color:var(--fsx-text2);margin-bottom:4px;}
.fsx-guide h3{font-size:12.5px;font-weight:600;color:var(--fsx-text);margin:16px 0 5px;}
.fsx-guide p{margin:0 0 6px;font-size:11.5px;line-height:1.7;color:var(--fsx-text2);}
.fsx-guide ol,.fsx-guide ul{margin:0 0 6px;padding-left:17px;display:flex;flex-direction:column;gap:4px;}
.fsx-guide li{font-size:11.5px;line-height:1.65;color:var(--fsx-text2);}
.fsx-guide code{font-size:10.5px;background:var(--fsx-layer1);border:1px solid var(--fsx-border1);border-radius:4px;padding:1px 4px;}
.fsx-guide-tip{color:var(--fsx-text3) !important;}
.fsx-guide-q{font-size:11.5px;font-weight:600;color:var(--fsx-text2);margin:10px 0 2px;}

/* ---------- diagnostics ---------- */
.fsx-checks{width:100%;max-width:420px;margin-top:4px;padding:10px 11px;border:1px solid var(--fsx-border1);
  border-radius:10px;background:var(--fsx-card);text-align:left;}
.fsx-checks-title{font-size:10px;text-transform:uppercase;letter-spacing:.06em;color:var(--fsx-text3);margin-bottom:6px;}
.fsx-check{display:flex;gap:6px;align-items:flex-start;font-size:11px;line-height:1.55;padding:1px 0;}
.fsx-check-mark{flex:0 0 auto;width:11px;text-align:center;}
.fsx-check-ok{color:var(--fsx-text3);}
.fsx-check-fail{color:var(--fsx-danger);}
.fsx-error{color:var(--fsx-danger);font-size:11px;line-height:1.5;padding:0 0 8px;word-break:break-word;flex:0 0 auto;}

/* ---------- transcript ---------- */
.fsx-scroll{flex:1 1 auto;min-height:0;overflow-y:auto;padding:2px 0 10px;}
.fsx-more{display:flex;justify-content:center;padding:5px 0 9px;}
.fsx-divider{display:flex;justify-content:center;padding:13px 0 6px;}
.fsx-divider span{font-size:10px;color:var(--fsx-text3);background:var(--fsx-layer1);padding:2px 9px;border-radius:999px;}
.fsx-msg{display:flex;gap:8px;align-items:flex-start;padding:3px 0;}
.fsx-msg-self{flex-direction:row-reverse;}
.fsx-msg-avatar{width:28px;height:28px;border-radius:50%;display:flex;align-items:center;justify-content:center;
  color:#fff;font-size:12px;font-weight:600;flex:0 0 auto;user-select:none;margin-top:2px;}
.fsx-gutter{width:28px;flex:0 0 auto;}
.fsx-msg-body{display:flex;flex-direction:column;gap:3px;max-width:78%;min-width:0;}
.fsx-msg-self .fsx-msg-body{align-items:flex-end;}
.fsx-msg-name{font-size:10.5px;color:var(--fsx-text3);padding:0 4px;line-height:1.3;
  max-width:100%;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;}
.fsx-bubble{padding:7px 11px;border-radius:12px;border-top-left-radius:4px;background:var(--fsx-layer1);
  border:1px solid var(--fsx-border1);font-size:12.5px;line-height:1.6;word-break:break-word;min-width:0;max-width:100%;}
.fsx-bubble-self{background:var(--fsx-bubble-self);border-color:var(--fsx-bubble-self-border);
  border-top-left-radius:12px;border-top-right-radius:4px;}
.fsx-bubble a{color:${LINK_COLOR};text-decoration:underline;text-underline-offset:2px;word-break:break-all;}
.fsx-bubble a:hover{filter:brightness(1.12);}
.fsx-edited{font-size:9.5px;color:var(--fsx-text3);margin-top:2px;}
.fsx-recall{display:flex;justify-content:center;padding:4px 0;font-size:10.5px;color:var(--fsx-text3);}
.fsx-images{display:flex;flex-direction:column;gap:5px;margin-bottom:4px;}
.fsx-img{display:block;max-width:100%;max-height:220px;border-radius:10px;object-fit:cover;
  cursor:zoom-in;transition:filter .15s ease,transform .15s ease;background:var(--fsx-layer2);}
.fsx-img:hover{filter:brightness(.95);transform:translateY(-1px);}
.fsx-footer{display:flex;align-items:center;gap:8px;padding:8px 0;border-top:1px solid var(--fsx-border1);
  font-size:10.5px;color:var(--fsx-text3);flex:0 0 auto;}
.fsx-footer-main{flex:1 1 auto;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;}

/* ---------- dialog ---------- */
.fsx-mask{position:fixed;inset:0;z-index:2100;background:rgba(10,12,16,.42);backdrop-filter:blur(2px);
  display:flex;align-items:center;justify-content:center;padding:22px;}
.fsx-modal{width:100%;max-width:392px;max-height:86vh;overflow-y:auto;
  background:var(--fsx-modal-bg);border:1px solid var(--fsx-border2);border-radius:14px;
  box-shadow:0 18px 50px rgba(0,0,0,.26);padding:18px 18px 16px;display:flex;flex-direction:column;gap:14px;}
.fsx-modal-head{display:flex;flex-direction:column;gap:3px;}
.fsx-modal-title{font-size:13.5px;font-weight:600;}
.fsx-modal-sub{font-size:10.5px;color:var(--fsx-text3);line-height:1.5;word-break:break-all;}
.fsx-field{display:flex;flex-direction:column;gap:7px;}
.fsx-label{font-size:10.5px;color:var(--fsx-text3);letter-spacing:.02em;}
.fsx-pills{display:flex;flex-wrap:wrap;gap:6px;}
.fsx-pill{appearance:none;border:1px solid var(--fsx-border2);background:transparent;color:var(--fsx-text2);
  font-size:11px;padding:4px 11px;border-radius:999px;cursor:pointer;
  transition:background .15s ease,color .15s ease,border-color .15s ease;}
.fsx-pill:hover{border-color:var(--fsx-border3);color:var(--fsx-text);}
.fsx-pill-active{background:var(--fsx-accent);border-color:transparent;color:#fff;}
.fsx-pill-active:hover{background:var(--fsx-accent);color:#fff;filter:brightness(1.06);}
.fsx-modal-actions{display:flex;align-items:center;gap:8px;justify-content:flex-end;padding-top:2px;}
.fsx-modal-remove{margin-right:auto;}

/* ---------- image viewer ---------- */
.fsx-viewer{position:fixed;inset:0;z-index:2000;background:rgba(8,10,14,.8);display:flex;
  flex-direction:column;align-items:center;justify-content:center;gap:12px;padding:22px;
  backdrop-filter:blur(2px);}
.fsx-viewer-img{max-width:90vw;max-height:78vh;object-fit:contain;border-radius:8px;
  box-shadow:0 16px 48px rgba(0,0,0,.5);background:#0d0f13;}
.fsx-viewer-bar{display:flex;align-items:center;gap:9px;color:rgba(255,255,255,.88);font-size:12px;
  max-width:90vw;flex-wrap:wrap;justify-content:center;}
.fsx-viewer-caption{opacity:.72;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;max-width:46vw;}
.fsx-viewer-btn{appearance:none;border:1px solid rgba(255,255,255,.24);background:rgba(255,255,255,.08);
  color:#fff;font-size:12px;padding:5px 11px;border-radius:7px;cursor:pointer;text-decoration:none;
  transition:background .15s ease;}
.fsx-viewer-btn:hover{background:rgba(255,255,255,.16);}

@media (prefers-reduced-motion: reduce){
  .fsx-btn,.fsx-icon-btn,.fsx-card,.fsx-img,.fsx-viewer-btn{transition:none;}
}
`;



    /* ---------------------------------- i18n ---------------------------------- */

    const MESSAGES = {
      zh: {
        appTitle: "飞书群",
        guideTitle: "飞书群消息",
        guideDesc: "多群同步状态、群消息列表与搜索",
        monitoring: "{n} 个群在监控",
        footerGroups: "{n} 个群 · 按各自的频率自动同步",
        addGroup: "添加群",
        addGroupHint: "从机器人所在的群选择",
        emptyTitle: "还没有监控任何群",
        emptyText: "点下方「添加群」开始：把机器人拉进群后，从候选列表里选群即可。",
        checksTitle: "环境自检",
        checksOk: "环境正常，可以添加群了。",
        checksFail: "请按上面的提示修复环境后再添加群。",
        loading: "加载中…",
        refresh: "刷新",
        refreshing: "刷新中…",
        settings: "设置",
        unnamed: "未命名群",
        fallbackGroup: "群",
        latestShort: "最新",
        dialogAddTitle: "添加飞书群",
        dialogEditTitle: "群设置",
        dialogAddDesc: "选择一个机器人所在的群；历史消息会自动回填。",
        fieldChatId: "群 ID（oc_ 开头）",
        chatIdPlaceholder: "oc_xxxxxxxxxxxx",
        pickTitle: "从机器人所在的群选择",
        pickRefresh: "读取机器人所在的群",
        pickRefreshAgain: "刷新候选群",
        pickLoading: "读取中…",
        pickEmpty: "还没有候选群：把机器人「{bot}」加进群后点「刷新候选群」。",
        pickMonitored: "已监控",
        pickChoose: "选择",
        pickSelected: "已选",
        pickError: "读取机器人所在的群失败：{msg}",
        pickBotFallback: "lark-cli 机器人",
        manualShow: "手动输入群 ID",
        manualHide: "收起手动输入",
        manualHint: "一般不用填：在候选列表里选群后会自动填入。群分享链接不含群 ID，不能用。",
        usageGuide: "使用说明",
        guideLink: "不知道机器人怎么加？查看使用说明",
        guideSub: "添加群与常见问题",
        guideDocLead: "「飞书群」会把飞书群聊同步到 DSH 右侧栏。先看怎么添加群，再看日常使用与常见问题。",
        guideAddTitle: "添加一个群",
        guideAddStep1: "在飞书里打开要监控的群 → 右上角「···」→「设置」→「群机器人」→「添加机器人」，搜索并添加「{bot}」。",
        guideAddStep2: "回到这里点「添加群」，在候选列表里点选这个群，再点「添加并同步」。",
        guideAddStep3: "群 ID 由插件自动填好，历史消息会在后台回填；之后按同步频率自动更新。",
        guideAddTip: "刚把机器人加进群时，候选列表可能还没有它，点一下「刷新候选群」即可。",
        guideIdTitle: "需要自己找 oc 群 ID 吗？",
        guideIdBody1: "不需要。飞书的群分享链接是邀请链接，里面只有 link_token，没有 oc_ 开头的群 ID；普通群设置里也看不到 oc_ 群 ID。",
        guideIdBody2: "在「添加群」里从候选列表选群时，插件会通过机器人所在的群自动拿到 oc_ 群 ID 并填入，日常添加不用手输。",
        guideManualTitle: "手动输入群 ID（高级）",
        guideManualBody: "只有已经从别的工具或接口拿到 oc_ 群 ID 时才用：在「添加群」弹窗里展开「手动输入群 ID」并填入。群分享链接不能用。",
        guideManageTitle: "日常使用",
        guideManage1: "点群卡片查看聊天记录；往上滑到底可点「加载更早的消息」。",
        guideManage2: "群详情顶部搜索框支持多个关键词，用空格分隔（全部匹配才显示）。",
        guideManage3: "右上角「同步」立即拉一次新消息；平时按群频率自动同步。群卡片「设置」里可以改频率或移除群。",
        guideManage4: "移除群只是停止同步并保留已存消息，不会退出飞书群。",
        guideFaqTitle: "常见问题",
        guideFaq1Q: "候选列表是空的？",
        guideFaq1A: "机器人还没被拉进群。回飞书把「{bot}」加进要监控的群，稍等几秒再点「刷新候选群」。",
        guideFaq2Q: "为什么群显示「已监控」？",
        guideFaq2A: "它已经在监控列表里了，不需要重复添加；点「取消」后直接点群卡片查看。",
        guideFaq3Q: "历史消息能拉到多早？",
        guideFaq3A: "取决于你的飞书账号在该群查看历史消息的权限；插件会从最早可读的消息开始回填，之后按频率同步新增消息。",
        guideFaq4Q: "图片和文件也会保存吗？",
        guideFaq4A: "消息记录会完整存入本机的 SQLite（默认 ~/.feishu-sync/feishu_sync.db）；图片、文件在详情页打开时按需缓存。",
        guideFaq5Q: "提示登录失效或缺少权限？",
        guideFaq5A: "在终端运行 lark-cli auth login 重新扫码授权，然后回这里刷新。",
        fieldInterval: "同步频率",
        intervalHint: "「跟随默认」使用插件配置的 intervalSec；频率越小，请求飞书接口越频繁。",
        intervalHintWith: "当前默认同步频率是 {duration}；频率越小，请求飞书接口越频繁。",
        intervalDefault: "跟随默认",
        intervalDefaultWith: "跟随默认（{duration}）",
        intervalMinutes: "{n} 分钟",
        intervalHour: "1 小时",
        everyMinutes: "{n} 分钟",
        everyHours: "{n} 小时",
        followDefault: "跟随默认",
        cancel: "取消",
        save: "保存",
        saving: "保存中…",
        addAndSync: "添加并同步",
        removeGroup: "移除群",
        confirmRemoveGroup: "确认移除群？",
        back: "返回群列表",
        sync: "同步",
        syncing: "同步中…",
        search: "搜索",
        searchPlaceholder: "搜索本群消息，空格分隔多个关键词",
        loadOlder: "加载更早的消息",
        noMatch: "没有匹配的消息",
        noMessages: "这个群还没有消息",
        noMatchHint: "换个关键词试试，或清空搜索查看全部。",
        noMessagesHint: "点右上角「同步」拉取一次。",
        messagesCount: "{n} 条消息",
        matchedSuffix: " · 匹配「{q}」",
        searchFooter: "搜索「{q}」· {n} 条匹配",
        exitSearch: "退出搜索",
        recalled: "{name} 撤回了一条消息",
        edited: "已编辑",
        botName: "机器人",
        viewLarge: "点击查看大图",
        openOriginal: "打开原图",
        prevImage: "上一张",
        nextImage: "下一张",
        close: "关闭",
        loadFailed: "读取消息失败：{msg}",
        listFailed: "读取群列表失败：{msg}",
        syncFailed: "同步失败：{msg}",
        syncFailedExit: "同步失败（exit {code}）{out}",
        saveFailed: "保存失败",
      },
      en: {
        appTitle: "Feishu",
        guideTitle: "Feishu group messages",
        guideDesc: "Sync status, message list and search across groups",
        monitoring: "{n} groups monitored",
        footerGroups: "{n} groups · each follows its own interval",
        addGroup: "Add group",
        addGroupHint: "Pick from the bot's groups",
        emptyTitle: "No groups monitored yet",
        emptyText: "Click “Add group” below: add the bot to a group, then pick it from the candidates.",
        checksTitle: "Environment check",
        checksOk: "Environment looks good — you can add a group.",
        checksFail: "Fix the items above before adding a group.",
        loading: "Loading…",
        refresh: "Refresh",
        refreshing: "Refreshing…",
        settings: "Settings",
        unnamed: "Untitled group",
        fallbackGroup: "G",
        latestShort: "latest",
        dialogAddTitle: "Add a Feishu group",
        dialogEditTitle: "Group settings",
        dialogAddDesc: "Pick one of the bot's groups; history is backfilled automatically.",
        fieldChatId: "Group ID (starts with oc_)",
        chatIdPlaceholder: "oc_xxxxxxxxxxxx",
        pickTitle: "Pick from the bot's groups",
        pickRefresh: "Read the bot's groups",
        pickRefreshAgain: "Refresh candidates",
        pickLoading: "Loading…",
        pickEmpty: "No candidates yet: add “{bot}” to the group, then click “Refresh candidates”.",
        pickMonitored: "Monitored",
        pickChoose: "Pick",
        pickSelected: "Selected",
        pickError: "Could not read the bot's groups: {msg}",
        pickBotFallback: "the lark-cli bot",
        manualShow: "Enter group ID manually",
        manualHide: "Hide manual entry",
        manualHint: "Usually not needed: picking a candidate fills the ID in. A group share link has no group ID and won't work.",
        usageGuide: "How to use",
        guideLink: "Not sure how to add the bot? Open How to use",
        guideSub: "Adding groups and FAQ",
        guideDocLead: "“Feishu” syncs Feishu group chats into the DSH right sidebar. Start with adding a group, then day-to-day use and common questions.",
        guideAddTitle: "Add a group",
        guideAddStep1: "In Feishu, open the group → ··· → Settings → Bots → Add bot, then search for and add “{bot}”.",
        guideAddStep2: "Back here click “Add group”, pick the group in the candidate list, then click “Add and sync”.",
        guideAddStep3: "The group ID is filled in automatically and history is backfilled in the background; new messages sync on the group's interval.",
        guideAddTip: "If the candidate list doesn't show it right after adding the bot, click “Refresh candidates”.",
        guideIdTitle: "Do I need to find the oc_ group ID myself?",
        guideIdBody1: "No. A group link copied from Feishu is an invite link with only link_token and no oc_ group ID; oc_ IDs are not shown in normal group settings either.",
        guideIdBody2: "When you pick a group under “Add group”, the plugin gets its oc_ ID from the groups the bot has joined and fills it in; no typing needed.",
        guideManualTitle: "Manual group ID (advanced)",
        guideManualBody: "Only for an oc_ group ID you already got from another tool or API: expand “Enter group ID manually” in the Add-group dialog and paste it. Group share links don't work.",
        guideManageTitle: "Day to day",
        guideManage1: "Click a group card to read the chat; scroll up and click “Load earlier messages” for older ones.",
        guideManage2: "The search box at the top of a group accepts several words separated by spaces (all must match).",
        guideManage3: "“Sync” at the top right pulls new messages now; otherwise groups sync on their interval. “Settings” on a card edits the interval or removes the group.",
        guideManage4: "Removing a group only stops syncing and keeps stored messages; it does not leave the Feishu group.",
        guideFaqTitle: "Common questions",
        guideFaq1Q: "The candidate list is empty?",
        guideFaq1A: "The bot is not in the group yet. Add “{bot}” to the group in Feishu, wait a few seconds, then click “Refresh candidates”.",
        guideFaq2Q: "Why does a group say “Monitored”?",
        guideFaq2A: "It's already in the list, so there's nothing to add — click “Cancel” and open the group card.",
        guideFaq3Q: "How far back does history go?",
        guideFaq3A: "It depends on your Feishu account's permission to view history in that group; the plugin backfills from the earliest readable message and then syncs new ones.",
        guideFaq4Q: "Are images and files saved too?",
        guideFaq4A: "Message records are stored in local SQLite (default ~/.feishu-sync/feishu_sync.db); images and files are cached on demand when opened in the transcript.",
        guideFaq5Q: "Login expired or missing permissions?",
        guideFaq5A: "Run lark-cli auth login in a terminal to sign in again, then refresh here.",
        fieldInterval: "Sync interval",
        intervalHint: "“Default” uses the plugin's intervalSec. Shorter intervals mean more API calls.",
        intervalHintWith: "The current default interval is {duration}; shorter intervals mean more API calls.",
        intervalDefault: "Default",
        intervalDefaultWith: "Default ({duration})",
        intervalMinutes: "{n} min",
        intervalHour: "1 hour",
        everyMinutes: "{n} min",
        everyHours: "{n} h",
        followDefault: "Default",
        cancel: "Cancel",
        save: "Save",
        saving: "Saving…",
        addAndSync: "Add and sync",
        removeGroup: "Remove group",
        confirmRemoveGroup: "Remove this group?",
        back: "Back to groups",
        sync: "Sync",
        syncing: "Syncing…",
        search: "Search",
        searchPlaceholder: "Search this group; separate words with spaces",
        loadOlder: "Load earlier messages",
        noMatch: "No matching messages",
        noMessages: "No messages in this group yet",
        noMatchHint: "Try another keyword, or clear the search to see everything.",
        noMessagesHint: "Use “Sync” in the header to pull messages.",
        messagesCount: "{n} messages",
        matchedSuffix: " · matching “{q}”",
        searchFooter: "“{q}” · {n} matches",
        exitSearch: "Exit search",
        recalled: "{name} recalled a message",
        edited: "edited",
        botName: "Bot",
        viewLarge: "Click to view larger",
        openOriginal: "Open original",
        prevImage: "Previous",
        nextImage: "Next",
        close: "Close",
        loadFailed: "Could not load messages: {msg}",
        listFailed: "Could not load groups: {msg}",
        syncFailed: "Sync failed: {msg}",
        syncFailedExit: "Sync failed (exit {code}) {out}",
        saveFailed: "Could not save",
      },
    };

    /** The host locale service is attached during apply; listeners re-render on switch. */
    const localeStore = { active: "", listeners: new Set() };
    /** Remember the bot name across dialog/guide opens so the guide doesn't flash a fallback. */
    const botStore = { name: "" };

    function attachLocale(service) {
      if (service === null || service === undefined) return;
      const sync = () => {
        try {
          const snapshot = typeof service.getSnapshot === "function" ? service.getSnapshot() : null;
          localeStore.active = (snapshot && snapshot.active) || "";
        } catch {
          localeStore.active = "";
        }
        for (const listener of localeStore.listeners) listener();
      };
      sync();
      if (typeof service.subscribe === "function") {
        try {
          service.subscribe(sync);
        } catch {
          // A service without a working subscribe still yields the initial value.
        }
      }
    }

    function currentLang() {
      const raw =
        localeStore.active ||
        (typeof navigator !== "undefined" && navigator.language ? navigator.language : "") ||
        "en";
      return String(raw).toLowerCase().startsWith("zh") ? "zh" : "en";
    }

    /** Translate a UI key; `{name}` placeholders interpolate from `params`. */
    function t(key, params) {
      const catalog = MESSAGES[currentLang()] || MESSAGES.en;
      let text = catalog[key];
      if (text === undefined) text = MESSAGES.en[key];
      if (text === undefined) return key;
      if (params !== undefined) {
        for (const [name, value] of Object.entries(params)) {
          text = text.replaceAll(`{${name}}`, String(value));
        }
      }
      return text;
    }

    /** Re-render when the host language changes. */
    function useLocaleTick() {
      const [, bump] = React.useState(0);
      React.useEffect(() => {
        const listener = () => bump((value) => value + 1);
        localeStore.listeners.add(listener);
        return () => localeStore.listeners.delete(listener);
      }, []);
    }

    const AVATAR_COLORS = [
      "#5b8def", "#e07a5f", "#4fae7a", "#b07cc6", "#c99a3f", "#5aa9c9", "#8a7fc9", "#d97aa6",
    ];

    // A message body is plain text; links inside it must become anchors. The
    // bare-domain branch is deliberate: Feishu shares often carry "arxiv.org/abs/…"
    // without a scheme, and an email must not become a link.
    const URL_RE =
      /(https?:\/\/[^\s<>"')]+|www\.[^\s<>"')]+|(?:[a-zA-Z0-9-]+\.)+(?:com|org|net|io|ai|dev|cn|co|me|xyz|edu|gov)(?:\/[^\s<>"')]*)?)/g;
    const TRAILING_PUNCT = ",.;:!?，。；：！？、）》」』”’";

    function hrefOf(raw) {
      return /^https?:\/\//i.test(raw) ? raw : `https://${raw}`;
    }

    /** Split message text into plain and link runs. */
    function segmentsOf(text) {
      const source = String(text || "");
      const parts = [];
      let last = 0;
      URL_RE.lastIndex = 0;
      let match;
      while ((match = URL_RE.exec(source)) !== null) {
        const before = match.index === 0 ? "" : source[match.index - 1];
        if (before === "@" || /[A-Za-z0-9_]/.test(before)) continue;
        let trimmed = match[0];
        while (trimmed.length > 0 && TRAILING_PUNCT.includes(trimmed[trimmed.length - 1])) {
          trimmed = trimmed.slice(0, -1);
        }
        if (trimmed.length < 4) continue;
        if (match.index > last) parts.push({ kind: "text", value: source.slice(last, match.index) });
        parts.push({ kind: "link", value: trimmed, href: hrefOf(trimmed) });
        last = match.index + trimmed.length;
        URL_RE.lastIndex = last;
      }
      if (last < source.length) parts.push({ kind: "text", value: source.slice(last) });
      return parts;
    }

    function colorOf(id) {
      const value = String(id || "?");
      let hash = 0;
      for (let i = 0; i < value.length; i += 1) hash = (hash * 31 + value.charCodeAt(i)) | 0;
      return AVATAR_COLORS[Math.abs(hash) % AVATAR_COLORS.length];
    }

    function shortId(id) {
      const value = String(id || "");
      return value.length > 16 ? `${value.slice(0, 8)}…${value.slice(-4)}` : value || "-";
    }

    function isBot(id) {
      return String(id || "").startsWith("cli_");
    }

    function displayName(item) {
      if (item.sender_name) return item.sender_name;
      if (isBot(item.sender_id)) return t("botName");
      return shortId(item.sender_id);
    }

    function initialOf(item) {
      if (isBot(item.sender_id)) return "R";
      const name = displayName(item).trim();
      return name ? name.slice(0, 1).toUpperCase() : "?";
    }

    async function readJson(url, init) {
      const response = await fetch(
        url,
        Object.assign({ headers: { accept: "application/json" } }, init || {}),
      );
      const payload = await response.json().catch(() => ({}));
      if (!response.ok) {
        throw new Error(payload && payload.error ? payload.error : `HTTP ${response.status}`);
      }
      return payload;
    }

    function Avatar({ item }) {
      return h(
        "div",
        {
          className: "fsx-msg-avatar",
          style: { background: colorOf(item.sender_id) },
          "aria-hidden": true,
        },
        initialOf(item),
      );
    }

    function imageUrl(item, key) {
      return (
        `api/feishu-sync/image?message_id=${encodeURIComponent(item.message_id)}` +
        `&image_key=${encodeURIComponent(key)}&chat_id=${encodeURIComponent(item.chat_id || "")}`
      );
    }

    function ImageStrip({ item, onOpen }) {
      const keys = Array.isArray(item.image_keys) ? item.image_keys : [];
      if (keys.length === 0) return null;
      return h(
        "div",
        { className: "fsx-images" },
        keys.slice(0, 6).map((key, index) =>
          h("img", {
            key,
            className: "fsx-img",
            src: imageUrl(item, key),
            loading: "lazy",
            alt: "",
            onClick: () =>
              onOpen(
                keys.map((k) => ({ src: imageUrl(item, k), message: item })),
                index,
              ),
            title: t("viewLarge"),
          }),
        ),
      );
    }

    function BubbleText({ item }) {
      const text = String(item.plain_text || "").trim();
      const onlyImages =
        Array.isArray(item.image_keys) && item.image_keys.length > 0 && (text === "[图片]" || text === "");
      if (onlyImages) return null;
      const parts = segmentsOf(text || `[${item.msg_type}]`);
      return h(
        "div",
        null,
        parts.map((part, index) =>
          part.kind === "link"
            ? h(
                "a",
                { key: index, href: part.href, target: "_blank", rel: "noopener noreferrer", title: part.href },
                part.value,
              )
            : h("span", { key: index }, part.value),
        ),
      );
    }

    /** Full-screen image viewer: click the backdrop or press Escape to close. */
    function ImageViewer({ viewer, onClose, onStep }) {
      const total = viewer.items.length;
      React.useEffect(() => {
        const onKey = (event) => {
          if (event.key === "Escape") {
            event.stopPropagation();
            onClose();
          } else if (event.key === "ArrowLeft" && total > 1) {
            event.preventDefault();
            onStep(-1);
          } else if (event.key === "ArrowRight" && total > 1) {
            event.preventDefault();
            onStep(1);
          }
        };
        window.addEventListener("keydown", onKey, true);
        return () => window.removeEventListener("keydown", onKey, true);
      }, [onClose, onStep, total]);

      const current = viewer.items[viewer.index] || viewer.items[0];
      const message = current.message || {};
      const caption = `${displayName(message)}${message.create_time_text ? ` · ${message.create_time_text}` : ""}`;

      return h(
        "div",
        { className: "fsx-viewer", onClick: onClose },
        h(
          "div",
          { onClick: (event) => event.stopPropagation() },
          h("img", { className: "fsx-viewer-img", src: current.src, alt: "" }),
        ),
        h(
          "div",
          { className: "fsx-viewer-bar", onClick: (event) => event.stopPropagation() },
          total > 1 ? h("span", null, `${viewer.index + 1} / ${total}`) : null,
          h("span", { className: "fsx-viewer-caption" }, caption),
          total > 1 ? h("button", { className: "fsx-viewer-btn", onClick: () => onStep(-1) }, t("prevImage")) : null,
          total > 1 ? h("button", { className: "fsx-viewer-btn", onClick: () => onStep(1) }, t("nextImage")) : null,
          h(
            "a",
            { className: "fsx-viewer-btn", href: current.src, target: "_blank", rel: "noopener noreferrer" },
            t("openOriginal"),
          ),
          h("button", { className: "fsx-viewer-btn", onClick: onClose }, t("close")),
        ),
      );
    }

    function TimeDivider({ text }) {
      return h("div", { className: "fsx-divider" }, h("span", null, text));
    }

    function chatRows(items, selfId, onOpenImage) {
      const rows = [];
      let last = null;
      for (let index = 0; index < items.length; index += 1) {
        const item = items[index];
        const ts = Number(item.create_time) || 0;
        if (last === null || ts - Number(last.create_time) > DIVIDER_MS) {
          rows.push(h(TimeDivider, { key: `t-${item.message_id}`, text: item.create_time_text || "" }));
        }
        const self = item.sender_id === selfId;
        const grouped =
          last !== null &&
          !self &&
          last.sender_id === item.sender_id &&
          ts - Number(last.create_time) <= GROUP_MS;
        last = item;

        if (item.deleted) {
          rows.push(
            h("div", { key: item.message_id, className: "fsx-recall" }, t("recalled", { name: displayName(item) })),
          );
          continue;
        }

        rows.push(
          h(
            "div",
            { key: item.message_id, className: self ? "fsx-msg fsx-msg-self" : "fsx-msg" },
            grouped ? h("div", { className: "fsx-gutter" }) : h(Avatar, { item }),
            h(
              "div",
              { className: "fsx-msg-body" },
              !grouped ? h("div", { className: "fsx-msg-name" }, displayName(item)) : null,
              h(
                "div",
                { className: self ? "fsx-bubble fsx-bubble-self" : "fsx-bubble" },
                h(ImageStrip, { item, onOpen: onOpenImage }),
                h(BubbleText, { item }),
                item.updated ? h("div", { className: "fsx-edited" }, t("edited")) : null,
              ),
            ),
          ),
        );
      }
      return rows;
    }

    /* ------------------------------ group detail ------------------------------ */

    function ChatDetail({ chat, selfOpenId, onBack }) {
      const [items, setItems] = React.useState([]);
      const [total, setTotal] = React.useState(0);
      const [query, setQuery] = React.useState("");
      const [input, setInput] = React.useState("");
      const [offset, setOffset] = React.useState(0);
      const [hasMore, setHasMore] = React.useState(false);
      const [loading, setLoading] = React.useState(false);
      const [syncing, setSyncing] = React.useState(false);
      const [error, setError] = React.useState("");
      const [viewer, setViewer] = React.useState(null);
      const scrollRef = React.useRef(null);
      const stickToBottom = React.useRef(true);

      const openImage = React.useCallback((list, index) => setViewer({ items: list, index }), []);
      const closeImage = React.useCallback(() => setViewer(null), []);
      const stepImage = React.useCallback(
        (delta) =>
          setViewer((current) =>
            current === null
              ? null
              : { ...current, index: (current.index + delta + current.items.length) % current.items.length },
          ),
        [],
      );

      const loadMessages = async (nextQuery, nextOffset, mode) => {
        setLoading(true);
        setError("");
        try {
          const url =
            `api/feishu-sync/messages?chat_id=${encodeURIComponent(chat.chat_id)}` +
            `&query=${encodeURIComponent(nextQuery)}&limit=${PAGE_SIZE}&offset=${nextOffset}`;
          const data = await readJson(url);
          const fresh = (Array.isArray(data.items) ? data.items : []).slice().reverse();
          setTotal(Number(data.total) || 0);
          setHasMore(Boolean(data.has_more));
          setOffset(nextOffset);
          if (mode === "older") {
            setItems((current) => fresh.concat(current));
          } else {
            setItems(fresh);
            stickToBottom.current = true;
          }
          setQuery(nextQuery);
        } catch (cause) {
          setError(t("loadFailed", { msg: String(cause && cause.message ? cause.message : cause) }));
        } finally {
          setLoading(false);
        }
      };

      React.useEffect(() => {
        loadMessages("", 0, "new");
        // eslint-disable-next-line react-hooks/exhaustive-deps
      }, [chat.chat_id]);

      React.useEffect(() => {
        const node = scrollRef.current;
        if (node && stickToBottom.current) {
          node.scrollTop = node.scrollHeight;
          stickToBottom.current = false;
        }
      }, [items]);

      const onSubmit = (event) => {
        if (event) event.preventDefault();
        setInput(input.trim());
        loadMessages(input.trim(), 0, "new");
      };

      const doSync = async () => {
        setSyncing(true);
        setError("");
        try {
          const result = await readJson(
            `api/feishu-sync/sync?chat_id=${encodeURIComponent(chat.chat_id)}`,
            { method: "POST" },
          );
          if (result && result.ok === false) {
            setError(t("syncFailedExit", { code: result.code, out: result.output || "" }));
          }
          await loadMessages(query, 0, "new");
        } catch (cause) {
          setError(t("syncFailed", { msg: String(cause && cause.message ? cause.message : cause) }));
        } finally {
          setSyncing(false);
        }
      };

      const rows = chatRows(items, selfOpenId, openImage);

      return h(
        "div",
        { className: "fsx-root", style: ROOT_VARS },
        h("style", { dangerouslySetInnerHTML: { __html: CSS } }),
        h(
          "div",
          { className: "fsx-frame" },
          h(
            "div",
            { className: "fsx-header" },
            h("button", { className: "fsx-icon-btn", onClick: onBack, title: t("back") }, "‹"),
            h(
              "div",
              { className: "fsx-header-main" },
              h("div", { className: "fsx-title" }, chat.name || t("unnamed")),
              h("div", { className: "fsx-sub" }, `${t("messagesCount", { n: total })}${query ? t("matchedSuffix", { q: query }) : ""}`),
            ),
            h(
              "button",
              { className: "fsx-btn fsx-btn-primary", onClick: doSync, disabled: syncing },
              syncing ? t("syncing") : t("sync"),
            ),
          ),
          h(
            "form",
            { className: "fsx-search", onSubmit },
            h("input", {
              className: "fsx-input",
              type: "text",
              value: input,
              onChange: (event) => setInput(event.target.value),
              placeholder: t("searchPlaceholder"),
              spellCheck: false,
            }),
            h("button", { className: "fsx-btn", type: "submit" }, t("search")),
          ),
          error ? h("div", { className: "fsx-error" }, error) : null,
          h(
            "div",
            { className: "fsx-scroll", ref: scrollRef },
            hasMore
              ? h(
                  "div",
                  { className: "fsx-more" },
                  h(
                    "button",
                    {
                      className: "fsx-btn",
                      disabled: loading,
                      onClick: () => {
                        stickToBottom.current = false;
                        loadMessages(query, offset + PAGE_SIZE, "older");
                      },
                    },
                    loading ? t("loading") : t("loadOlder"),
                  ),
                )
              : null,
            loading && rows.length === 0
              ? h("div", { className: "fsx-empty" }, h("div", { className: "fsx-empty-text" }, t("loading")))
              : rows.length === 0
                ? h(
                    "div",
                    { className: "fsx-empty" },
                    h("div", { className: "fsx-empty-title" }, query ? t("noMatch") : t("noMessages")),
                    h(
                      "div",
                      { className: "fsx-empty-text" },
                      query ? t("noMatchHint") : t("noMessagesHint"),
                    ),
                  )
                : rows,
          ),
          h(
            "div",
            { className: "fsx-footer" },
            h(
              "span",
              { className: "fsx-footer-main" },
              query ? t("searchFooter", { q: query, n: total }) : total ? t("messagesCount", { n: total }) : "",
            ),
            query
              ? h(
                  "button",
                  {
                    className: "fsx-mini",
                    onClick: () => {
                      setInput("");
                      loadMessages("", 0, "new");
                    },
                  },
                  t("exitSearch"),
                )
              : null,
          ),
        ),
        viewer === null ? null : h(ImageViewer, { viewer, onClose: closeImage, onStep: stepImage }),
      );
    }

    /* ------------------------------- group list ------------------------------- */

    function ChatList({ chats, loading, error, doctor, onOpen, onRefresh, onOpenGuide, defaultIntervalSec }) {
      const [dialog, setDialog] = React.useState(null);
      const [busy, setBusy] = React.useState(false);
      const [dialogError, setDialogError] = React.useState("");

      const openDialog = (next) => {
        setDialogError("");
        setDialog(next);
      };

      const closeDialog = () => {
        if (busy) return;
        setDialog(null);
        setDialogError("");
      };

      const submitDialog = async ({ chatId, interval }) => {
        if (dialog === null) return;
        setBusy(true);
        setDialogError("");
        try {
          const target = dialog.mode === "edit" ? dialog.chat.chat_id : chatId;
          const url =
            `api/feishu-sync/chats?chat_id=${encodeURIComponent(target)}` +
            `&interval=${encodeURIComponent(interval)}`;
          const payload = await readJson(url, { method: dialog.mode === "edit" ? "PATCH" : "POST" });
          if (payload.ok === false) {
            setDialogError(String(payload.error || t("saveFailed")));
            return;
          }
          const added = dialog.mode === "add" ? payload.chat : null;
          setDialog(null);
          await onRefresh();
          if (added) onOpen(added);
        } catch (cause) {
          setDialogError(String(cause && cause.message ? cause.message : cause));
        } finally {
          setBusy(false);
        }
      };

      const removeChat = async (chatId) => {
        setBusy(true);
        setDialogError("");
        try {
          await readJson(`api/feishu-sync/chats?chat_id=${encodeURIComponent(chatId)}`, {
            method: "DELETE",
          });
          setDialog(null);
          await onRefresh();
        } catch (cause) {
          setDialogError(String(cause && cause.message ? cause.message : cause));
        } finally {
          setBusy(false);
        }
      };

      const renderCard = (chat) =>
        h(
          "div",
          {
            key: chat.chat_id,
            className: "fsx-card",
            role: "button",
            tabIndex: 0,
            onClick: () => onOpen(chat),
            onKeyDown: (event) => {
              if (event.key === "Enter" || event.key === " ") {
                event.preventDefault();
                onOpen(chat);
              }
            },
          },
          h(
            "div",
            {
              className: "fsx-avatar",
              style: { width: 32, height: 32, fontSize: 13, background: colorOf(chat.chat_id) },
              "aria-hidden": true,
            },
            (chat.name || t("fallbackGroup")).slice(0, 1),
          ),
          h(
            "div",
            { className: "fsx-card-main" },
            h("div", { className: "fsx-card-title" }, chat.name || t("unnamed")),
            h(
              "div",
              { className: "fsx-card-sub" },
              `${chat.total || 0} · ${intervalLabel(chat.interval_sec, defaultIntervalSec)}` +
                (chat.last_message_text ? ` · ${t("latestShort")} ${chat.last_message_text.slice(5, 16)}` : ""),
            ),
          ),
          h("span", { className: "fsx-chevron" }, "›"),
          h(
            "div",
            { className: "fsx-card-actions", onClick: (event) => event.stopPropagation() },
            h(
              "button",
              { className: "fsx-mini", onClick: () => openDialog({ mode: "edit", chat }) },
              t("settings"),
            ),
          ),
        );

      return h(
        "div",
        { className: "fsx-root", style: ROOT_VARS },
        h("style", { dangerouslySetInnerHTML: { __html: CSS } }),
        h(
          "div",
          { className: "fsx-frame" },
          h(
            "div",
            { className: "fsx-header" },
            h(
              "div",
              { className: "fsx-header-main" },
              h("div", { className: "fsx-title" }, t("appTitle")),
              h("div", { className: "fsx-sub" }, t("monitoring", { n: chats.length })),
            ),
            h(
              "button",
              { type: "button", className: "fsx-mini", onClick: onOpenGuide },
              t("usageGuide"),
            ),
          ),
          error ? h("div", { className: "fsx-error" }, error) : null,
          h(
            "div",
            { className: "fsx-list" },
            loading && chats.length === 0
              ? h("div", { className: "fsx-empty" }, h("div", { className: "fsx-empty-text" }, t("loading")))
              : chats.length === 0
                ? h(
                    "div",
                    { className: "fsx-empty" },
                    h("div", { className: "fsx-empty-title" }, t("emptyTitle")),
                    h(
                      "div",
                      { className: "fsx-empty-text" },
                      t("emptyText"),
                    ),
                    doctor && Array.isArray(doctor.checks)
                      ? h(
                          "div",
                          { className: "fsx-checks" },
                          h("div", { className: "fsx-checks-title" }, t("checksTitle")),
                          doctor.checks.map((check) =>
                            h(
                              "div",
                              {
                                key: check.name,
                                className: check.ok ? "fsx-check fsx-check-ok" : "fsx-check fsx-check-fail",
                              },
                              h("span", { className: "fsx-check-mark" }, check.ok ? "✓" : "✕"),
                              h("span", null, `${check.name}：${check.detail}`),
                            ),
                          ),
                          h(
                            "div",
                            { className: doctor.ok ? "fsx-hint" : "fsx-check fsx-check-fail" },
                            doctor.ok ? t("checksOk") : t("checksFail"),
                          ),
                        )
                      : null,
                  )
                : chats.map(renderCard),
            h(
              "div",
              {
                className: "fsx-card fsx-card-add",
                role: "button",
                tabIndex: 0,
                onClick: () => openDialog({ mode: "add" }),
                onKeyDown: (event) => {
                  if (event.key === "Enter" || event.key === " ") {
                    event.preventDefault();
                    openDialog({ mode: "add" });
                  }
                },
              },
              h("span", { className: "fsx-card-add-icon" }, "+"),
              h("span", null, t("addGroup")),
              h("span", { className: "fsx-card-add-sub" }, t("addGroupHint")),
            ),
          ),
          h(
            "div",
            { className: "fsx-footer" },
            h("span", { className: "fsx-footer-main" }, t("footerGroups", { n: chats.length })),
            h("button", { className: "fsx-mini", onClick: onRefresh, disabled: loading }, loading ? t("refreshing") : t("refresh")),
          ),
        ),
        dialog === null
          ? null
          : h(ChatDialog, {
              mode: dialog.mode,
              chat: dialog.mode === "edit" ? dialog.chat : null,
              monitoredIds: chats.map((item) => item.chat_id),
              defaultIntervalSec,
              onOpenGuide: () => {
                setDialog(null);
                setDialogError("");
                onOpenGuide();
              },
              onClose: closeDialog,
              onSubmit: submitDialog,
              onRemove: removeChat,
              busy,
              error: dialogError,
            }),
      );
    }

    /* ---------------------------------- dialog --------------------------------- */

    /** Interval presets; labels resolve at render time so they follow the locale. */
    const INTERVAL_CHOICES = [
      { value: 0, key: "intervalDefault" },
      { value: 60, key: "intervalMinutes", params: { n: 1 } },
      { value: 300, key: "intervalMinutes", params: { n: 5 } },
      { value: 600, key: "intervalMinutes", params: { n: 10 } },
      { value: 1800, key: "intervalMinutes", params: { n: 30 } },
      { value: 3600, key: "intervalHour" },
    ];

    /** "5 分钟" / "1 小时" (or the English equivalents) for a duration in seconds. */
    function durationLabel(seconds) {
      if (!seconds) return "";
      if (seconds < 3600) return t("everyMinutes", { n: Math.max(1, Math.round(seconds / 60)) });
      return t("everyHours", { n: Math.max(1, Math.round(seconds / 3600)) });
    }

    /** "跟随默认" plus the actual default duration, when the status endpoint provided it. */
    function defaultIntervalLabel(defaultIntervalSec) {
      const duration = durationLabel(defaultIntervalSec);
      return duration === "" ? t("followDefault") : t("intervalDefaultWith", { duration });
    }

    function intervalLabel(intervalSec, defaultIntervalSec) {
      if (!intervalSec) return defaultIntervalLabel(defaultIntervalSec);
      return durationLabel(intervalSec);
    }

    /**
     * One modal serves both "add a group" and "edit this group": the only
     * difference is the identity block and whether a remove action is offered.
     */
    function ChatDialog({
      mode,
      chat,
      monitoredIds,
      defaultIntervalSec,
      onClose,
      onSubmit,
      onRemove,
      onOpenGuide,
      busy,
      error,
    }) {
      const editing = mode === "edit";
      const [chatId, setChatId] = React.useState("");
      const [interval, setIntervalValue] = React.useState(
        editing && chat && chat.interval_sec ? Number(chat.interval_sec) : 0,
      );
      const [confirmRemove, setConfirmRemove] = React.useState(false);
      const [candidates, setCandidates] = React.useState([]);
      const [candLoading, setCandLoading] = React.useState(false);
      const [candError, setCandError] = React.useState("");
      const [botName, setBotName] = React.useState("");
      const [manualOpen, setManualOpen] = React.useState(false);
      const monitored = new Set(Array.isArray(monitoredIds) ? monitoredIds : []);
      const botLabel = botName || t("pickBotFallback");

      const loadCandidates = React.useCallback(async () => {
        setCandLoading(true);
        setCandError("");
        try {
          const data = await readJson("api/feishu-sync/bot-chats");
          if (data.ok === false) {
            setCandidates([]);
            setCandError(String(data.error || "lark-cli"));
            return;
          }
          setCandidates(Array.isArray(data.chats) ? data.chats : []);
          const name = (data.bot && data.bot.name) || "";
          if (name !== "") botStore.name = name;
          setBotName(name);
        } catch (cause) {
          setCandidates([]);
          setCandError(String(cause && cause.message ? cause.message : cause));
        } finally {
          setCandLoading(false);
        }
      }, []);

      React.useEffect(() => {
        if (!editing) loadCandidates();
      }, [editing, loadCandidates]);

      React.useEffect(() => {
        const onKey = (event) => {
          if (event.key === "Escape") {
            event.stopPropagation();
            onClose();
          }
        };
        window.addEventListener("keydown", onKey, true);
        return () => window.removeEventListener("keydown", onKey, true);
      }, [onClose]);

      const submit = (event) => {
        if (event) event.preventDefault();
        if (busy) return;
        if (!editing && chatId.trim() === "") return;
        onSubmit({ chatId: chatId.trim(), interval });
      };

      return h(
        "div",
        {
          className: "fsx-mask",
          onClick: onClose,
          role: "presentation",
        },
        h(
          "form",
          {
            className: "fsx-modal",
            onClick: (event) => event.stopPropagation(),
            onSubmit: submit,
            role: "dialog",
            "aria-modal": "true",
          },
          h(
            "div",
            { className: "fsx-modal-head" },
            h("div", { className: "fsx-modal-title" }, editing ? t("dialogEditTitle") : t("dialogAddTitle")),
            h(
              "div",
              { className: "fsx-modal-sub" },
              editing
                ? `${(chat && chat.name) || t("unnamed")} · ${(chat && chat.chat_id) || ""}`
                : t("dialogAddDesc"),
            ),
          ),
          editing
            ? null
            : h(
                "div",
                { className: "fsx-pick" },
                h(
                  "div",
                  { className: "fsx-pick-head" },
                  h("div", { className: "fsx-label" }, t("pickTitle")),
                  h(
                    "button",
                    {
                      type: "button",
                      className: "fsx-mini",
                      onClick: loadCandidates,
                      disabled: candLoading,
                    },
                    candLoading
                      ? t("pickLoading")
                      : candidates.length > 0
                        ? t("pickRefreshAgain")
                        : t("pickRefresh"),
                  ),
                ),
                candError
                  ? h(
                      "div",
                      { className: "fsx-error", style: { padding: 0 } },
                      t("pickError", { msg: candError }),
                    )
                  : candidates.length === 0
                    ? candLoading
                      ? null
                      : h("div", { className: "fsx-hint" }, t("pickEmpty", { bot: botLabel }))
                    : h(
                        "div",
                        { className: "fsx-cands" },
                        candidates.map((item) => {
                          const watched = monitored.has(item.chat_id);
                          const selected = chatId === item.chat_id;
                          return h(
                            "button",
                            {
                              key: item.chat_id,
                              type: "button",
                              className: selected ? "fsx-cand fsx-cand-active" : "fsx-cand",
                              disabled: watched,
                              onClick: () => setChatId(item.chat_id),
                              title: item.chat_id,
                            },
                            h("span", { className: "fsx-cand-name" }, item.name || t("unnamed")),
                            h(
                              "span",
                              { className: "fsx-cand-state" },
                              watched
                                ? t("pickMonitored")
                                : selected
                                  ? t("pickSelected")
                                  : t("pickChoose"),
                            ),
                          );
                        }),
                      ),
                h(
                  "button",
                  { type: "button", className: "fsx-link-btn", onClick: onOpenGuide },
                  t("guideLink"),
                ),
              ),
          editing
            ? null
            : h(
                "div",
                { className: "fsx-manual" },
                h(
                  "button",
                  {
                    type: "button",
                    className: "fsx-link-btn",
                    "aria-expanded": manualOpen,
                    onClick: () => setManualOpen((value) => !value),
                  },
                  manualOpen ? t("manualHide") : t("manualShow"),
                ),
                manualOpen
                  ? h(
                      "div",
                      { className: "fsx-field", style: { alignSelf: "stretch" } },
                      h("div", { className: "fsx-label" }, t("fieldChatId")),
                      h("input", {
                        className: "fsx-input",
                        type: "text",
                        value: chatId,
                        onChange: (event) => setChatId(event.target.value),
                        placeholder: t("chatIdPlaceholder"),
                        autoFocus: true,
                        spellCheck: false,
                      }),
                      h("div", { className: "fsx-hint" }, t("manualHint")),
                    )
                  : null,
              ),
          h(
            "div",
            { className: "fsx-field" },
            h("div", { className: "fsx-label" }, t("fieldInterval")),
            h(
              "div",
              { className: "fsx-pills", role: "radiogroup", "aria-label": t("fieldInterval") },
              INTERVAL_CHOICES.map((choice) =>
                h(
                  "button",
                  {
                    key: choice.value,
                    type: "button",
                    role: "radio",
                    "aria-checked": interval === choice.value,
                    className: interval === choice.value ? "fsx-pill fsx-pill-active" : "fsx-pill",
                    onClick: () => setIntervalValue(choice.value),
                  },
                  choice.value === 0
                    ? defaultIntervalLabel(defaultIntervalSec)
                    : choice.params
                      ? t(choice.key, choice.params)
                      : t(choice.key),
                ),
              ),
            ),
            h(
              "div",
              { className: "fsx-hint" },
              defaultIntervalSec > 0
                ? t("intervalHintWith", { duration: durationLabel(defaultIntervalSec) })
                : t("intervalHint"),
            ),
          ),
          error ? h("div", { className: "fsx-error", style: { padding: 0 } }, error) : null,
          h(
            "div",
            { className: "fsx-modal-actions" },
            editing
              ? h(
                  "button",
                  {
                    type: "button",
                    className: confirmRemove ? "fsx-btn fsx-btn-danger fsx-modal-remove" : "fsx-btn fsx-modal-remove",
                    disabled: busy,
                    onClick: () => {
                      if (!confirmRemove) {
                        setConfirmRemove(true);
                        return;
                      }
                      onRemove(chat.chat_id);
                    },
                  },
                  confirmRemove ? t("confirmRemoveGroup") : t("removeGroup"),
                )
              : null,
            h("button", { type: "button", className: "fsx-btn", onClick: onClose }, t("cancel")),
            h(
              "button",
              {
                type: "submit",
                className: "fsx-btn fsx-btn-primary",
                disabled: busy || (!editing && chatId.trim() === ""),
              },
              busy ? t("saving") : editing ? t("save") : t("addAndSync"),
            ),
          ),
        ),
      );
    }

    /* --------------------------------- shell --------------------------------- */

    function FeishuPanel() {
      useLocaleTick();
      const [chats, setChats] = React.useState([]);
      const [doctor, setDoctor] = React.useState(null);
      const [selfOpenId, setSelfOpenId] = React.useState("");
      const [loading, setLoading] = React.useState(false);
      const [error, setError] = React.useState("");
      const [view, setView] = React.useState({ kind: "list" });
      const [current, setCurrent] = React.useState(null);
      const [defaultIntervalSec, setDefaultIntervalSec] = React.useState(0);

      const loadChats = React.useCallback(async () => {
        setLoading(true);
        setError("");
        try {
          const data = await readJson("api/feishu-sync/chats");
          const list = Array.isArray(data) ? data : [];
          setChats(list);
          if (list.length === 0) {
            readJson(`api/feishu-sync/doctor?lang=${currentLang()}`)
              .then((payload) => setDoctor(payload))
              .catch(() => setDoctor(null));
          }
        } catch (cause) {
          setError(t("listFailed", { msg: String(cause && cause.message ? cause.message : cause) }));
        } finally {
          setLoading(false);
        }
      }, []);

      React.useEffect(() => {
        loadChats();
        readJson("api/feishu-sync/status")
          .then((data) => {
            setSelfOpenId(data.self_open_id || "");
            setDefaultIntervalSec(Number(data.sync && data.sync.intervalSec) || 0);
          })
          .catch(() => {});
        const timer = setInterval(loadChats, 30_000);
        return () => clearInterval(timer);
      }, [loadChats]);

      const openChat = React.useCallback((chat) => {
        setCurrent(chat);
        setView({ kind: "detail" });
      }, []);
      const openGuide = React.useCallback(() => setView({ kind: "guide" }), []);

      if (view.kind === "guide") {
        return h(UsageGuide, {
          onBack: () => {
            setView({ kind: "list" });
            loadChats();
          },
        });
      }

      if (view.kind === "detail" && current !== null) {
        return h(ChatDetail, {
          chat: current,
          selfOpenId,
          onBack: () => {
            setView({ kind: "list" });
            loadChats();
          },
        });
      }

      return h(ChatList, {
        chats,
        loading,
        error,
        doctor,
        onOpen: openChat,
        onRefresh: loadChats,
        onOpenGuide: openGuide,
        defaultIntervalSec,
      });
    }

    /** The usage document lives on its own page inside the panel, not in the add-group dialog. */
    function UsageGuide({ onBack }) {
      const [botName, setBotName] = React.useState(botStore.name);

      React.useEffect(() => {
        readJson("api/feishu-sync/bot-chats")
          .then((data) => {
            if (data && data.ok !== false && data.bot && data.bot.name) {
              botStore.name = data.bot.name;
              setBotName(data.bot.name);
            }
          })
          .catch(() => {});
      }, []);

      const botLabel = botName || t("pickBotFallback");
      const faqs = [1, 2, 3, 4, 5];

      return h(
        "div",
        { className: "fsx-root", style: ROOT_VARS },
        h("style", { dangerouslySetInnerHTML: { __html: CSS } }),
        h(
          "div",
          { className: "fsx-frame" },
          h(
            "div",
            { className: "fsx-header" },
            h("button", { className: "fsx-icon-btn", onClick: onBack, title: t("back") }, "‹"),
            h(
              "div",
              { className: "fsx-header-main" },
              h("div", { className: "fsx-title" }, t("usageGuide")),
              h("div", { className: "fsx-sub" }, t("guideSub")),
            ),
          ),
          h(
            "div",
            { className: "fsx-guide" },
            h("p", { className: "fsx-guide-lead" }, t("guideDocLead")),
            h("h3", null, t("guideAddTitle")),
            h(
              "ol",
              null,
              h("li", null, t("guideAddStep1", { bot: botLabel })),
              h("li", null, t("guideAddStep2")),
              h("li", null, t("guideAddStep3")),
            ),
            h("p", { className: "fsx-guide-tip" }, t("guideAddTip")),
            h("h3", null, t("guideIdTitle")),
            h("p", null, t("guideIdBody1")),
            h("p", null, t("guideIdBody2")),
            h("h3", null, t("guideManualTitle")),
            h("p", null, t("guideManualBody")),
            h("h3", null, t("guideManageTitle")),
            h(
              "ul",
              null,
              h("li", null, t("guideManage1")),
              h("li", null, t("guideManage2")),
              h("li", null, t("guideManage3")),
              h("li", null, t("guideManage4")),
            ),
            h("h3", null, t("guideFaqTitle")),
            faqs.map((n) =>
              h(
                "div",
                { key: n },
                h("div", { className: "fsx-guide-q" }, t(`guideFaq${n}Q`)),
                h("p", null, t(`guideFaq${n}A`, { bot: botLabel })),
              ),
            ),
          ),
        ),
      );
    }

    function Glyph() {
      return h(
        "svg",
        { viewBox: "0 0 16 16", width: 14, height: 14, "aria-hidden": true, style: { display: "block" } },
        h("path", {
          d: "M2.5 3.5h11a1 1 0 0 1 1 1v6a1 1 0 0 1-1 1H8l-3 2v-2H2.5a1 1 0 0 1-1-1v-6a1 1 0 0 1 1-1Z",
          fill: "none",
          stroke: "currentColor",
          strokeWidth: 1.3,
          strokeLinejoin: "round",
        }),
        h("path", { d: "M5 7h6M5 9.2h4", stroke: "currentColor", strokeWidth: 1.2, strokeLinecap: "round" }),
      );
    }

    return {
      inject: ["slots", "sidebarRight", "sidebarRightTabs"],
      apply(ctx) {
        // The host locale service decides zh vs en for every label below.
        let localeService = null;
        try {
          localeService = (ctx.get && ctx.get("locale")) || ctx.locale || null;
        } catch {
          localeService = null;
        }
        attachLocale(localeService);
        if (localeService === null && typeof ctx.inject === "function") {
          try {
            ctx.inject(["locale"], (scope) => attachLocale(scope.locale));
          } catch {
            // No locale service in this profile; browser language is the fallback.
          }
        }
        ctx.effect(() =>
          ctx.sidebarRightTabs.register({
            id: TAB_ID,
            kind: TAB_ID,
            title: () => t("appTitle"),
            guide: [
              {
                id: "feishu-sync-panel",
                order: 62,
                title: () => t("guideTitle"),
                description: () => t("guideDesc"),
                icon: Glyph,
              },
            ],
          }),
        );
        ctx.effect(() =>
          ctx.slots.inject("sidebar.right.pane.tab", () =>
            ctx.slots.register({ name: "sidebar.right.pane.tab", key: TAB_ID }, FeishuPanel),
          ),
        );
      },
    };
  },
});
