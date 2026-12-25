---
title: 游戏开发踩坑与调试备忘：主从调度、道具 ExtraData 与 UI 深度
date: 2024-10-30
authors: ser3ndipityz
tags:
  - 游戏开发
  - 踩坑记录
  - 调试
  - nshm
excerpt: 记录几条日常游戏开发中踩过的真实坑与调试技巧：playcenter 主从模式重复收消息、退还道具丢失 ExtraData、Unity UI 深度遮挡以及查看 pdef/Lua 类成员的方法。
---

## 1. `playcenter` 主从模式重复处理 `MessageHub` 消息

在 `playcenter` 主从架构下，**从 `playcenter` 同样会监听 `MessageHub` 的消息 `Emit`**。因此只应在主节点执行的 `Listen` 回调函数，入口必须显式判断当前是否为主调度节点：

```lua
if not g_ServiceMgr:IsMasterScheduler() then return end
```

## 2. 退还道具切忌用 `TemplateId` 重新创建

游戏中创建出来的道具往往携带 `ExtraData`（例如交易冷静期等额外状态信息）：

- 要么在功能流程设计上尽量避免给玩家退还道具；
- 如果确实需要退还，**必须在消耗道具时保留原物品的 `ExtraData`**，退还时据此还原出同样的道具。
- **不能直接拿 `TemplateId` 重新生成一个新物品退还**，否则会丢失原有 `ExtraData`，引发交易冷静期绕过等异常。

## 3. Unity 界面深度遮挡排查

开发试炼擂台界面时，遇到了摇杆界面遮挡试炼擂台界面的问题。

在 Unity 中排查两者的界面深度值，发现试炼擂台界面的深度比摇杆更深（导致渲染层级在摇杆下方）。最终通过调整 `UIOpen` 监听的消息和打开时机，让试炼擂台界面延后创建，层级深度即恢复正常。

## 4. 调试技巧：查看 `pdef` 类与 Lua 类的成员

- **成员变量**：直接 `print` 实例即可。
- **Lua 类成员函数**：直接 `print` 类名。
- **`pdef` 类成员函数**：需要打印对应 Lua 对象的 `metatable`：

```lua
local example = CCppExploreData:new()
ppp(getmetatable(example))
```
