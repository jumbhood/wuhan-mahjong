# 武汉麻将 - 简易在线房间

## 启动

```bash
python -m venv .venv
source .venv/bin/activate
pip install -r requirements.txt
uvicorn backend.main:app --reload --host 0.0.0.0 --port 8000
```

打开浏览器访问 `http://localhost:8000`。

## 一键同时启动前后端

在项目根目录执行：

```bash
make dev
```

该命令会启动：
- FastAPI backend: `http://localhost:8000`
- Next.js frontend: `http://localhost:3000`

可选环境变量：

```bash
BACKEND_HOST=0.0.0.0 BACKEND_PORT=8000 FRONTEND_PORT=3000 make dev
```

## Next.js Frontend (Migration)

已新增 `frontend/` 目录用于渐进迁移前端（保留原 `static/` 前端可继续使用）。

```bash
cd frontend
npm install
cp .env.local.example .env.local
npm run dev
```

默认访问 `http://localhost:3000`，当前由 Next.js 直接渲染 legacy 页面结构并复用原有前端逻辑（无 iframe）。

后端地址可在 `frontend/.env.local` 配置：

```bash
NEXT_PUBLIC_API_BASE=http://localhost:8000
NEXT_PUBLIC_WS_BASE=ws://localhost:8000
```

## 说明
- 房间与玩家都保存在服务内存里（无数据库）。
- 目前提供：创建/加入房间、四人凑齐后开局、摸牌/弃牌、吃/碰/杠/放炮/抢杠胡/一炮多响、算番（5 番起胡）。
- 默认规则：翻皮子定赖子（百搭），不含马牌与风牌限制。
- 现在默认“翻皮子定赖子”：皮子从牌墙翻出，赖子为皮子顺位（9→1，字牌按东南西北中发白循环）。

## 后端结构
- `backend/app.py`：FastAPI 应用入口
- `backend/routes.py`：HTTP/WebSocket 路由
- `backend/models.py`：数据结构
- `backend/tiles.py`：牌面与排序工具
- `backend/win.py`：胡牌与番型计算
- `backend/game.py`：对局流程与状态处理
- `backend/state.py`：内存房间与连接状态

## 牌面图片
- 将麻将牌图片放到 `static/tiles/` 目录，文件名需与牌面编码一致，例如：
  - `wan1.png` ... `wan9.png`
  - `tiao1.png` ... `tiao9.png`
  - `tong1.png` ... `tong9.png`
  - `dong.png` `nan.png` `xi.png` `bei.png` `zhong.png` `fa.png` `bai.png`
- 如果没有图片，会自动用文字渲染作为兜底。
