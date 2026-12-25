import json

from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.orm import Session

from ..db import ModelConfig, get_db
from ..providers import test_model_connection
from ..schemas import ModelConfigCreate, ModelConfigUpdate
from ..serializers import serialize_model

router = APIRouter(prefix="/api/models", tags=["models"])

MODEL_PRESETS = [
    {
        "label": "豆包 文本",
        "capability": "llm",
        "provider_type": "openai_compatible",
        "base_url": "https://ark.cn-beijing.volces.com/api/v3",
        "model_name": "doubao-seed-2-2-turbo-261215",
    },
    {
        "label": "豆包 生图 Seedream",
        "capability": "image",
        "provider_type": "openai_compatible",
        "base_url": "https://ark.cn-beijing.volces.com/api/v3",
        "model_name": "doubao-seedream-5-5-261028",
    },
    {
        "label": "豆包 生视频 Seedance",
        "capability": "video",
        "provider_type": "openai_compatible",
        "base_url": "https://ark.cn-beijing.volces.com/api/v3",
        "model_name": "doubao-seedance-2-6-261215",
    },
    {
        "label": "通义千问 文本",
        "capability": "llm",
        "provider_type": "openai_compatible",
        "base_url": "https://dashscope.aliyuncs.com/compatible-mode/v1",
        "model_name": "qwen3.8-flash",
    },
    {
        "label": "Kimi 文本",
        "capability": "llm",
        "provider_type": "openai_compatible",
        "base_url": "https://api.moonshot.cn/v1",
        "model_name": "kimi-k3",
    },
    {
        "label": "智谱 GLM 文本",
        "capability": "llm",
        "provider_type": "openai_compatible",
        "base_url": "https://open.bigmodel.cn/api/paas/v4",
        "model_name": "glm-5.3-flash",
    },
    {
        "label": "MiniMax 文本",
        "capability": "llm",
        "provider_type": "openai_compatible",
        "base_url": "https://api.minimaxi.com/v1",
        "model_name": "MiniMax-M3",
    },
    {
        "label": "HappyWan 生视频（阿里百炼）",
        "capability": "video",
        "provider_type": "openai_compatible",
        "base_url": "https://你的业务空间ID.cn-beijing.maas.aliyuncs.com/api/v1",
        "model_name": "happywan",
    },
    {
        "label": "通义万相 3.0 生视频（阿里百炼）",
        "capability": "video",
        "provider_type": "openai_compatible",
        "base_url": "https://你的业务空间ID.cn-beijing.maas.aliyuncs.com/api/v1",
        "model_name": "wan3.0-video",
    },
    {
        "label": "可灵 生视频（官方）",
        "capability": "video",
        "provider_type": "openai_compatible",
        "base_url": "https://api-beijing.klingai.com",
        "model_name": "kling-3.0",
    },
    {
        "label": "海螺 生视频（MiniMax 官方）",
        "capability": "video",
        "provider_type": "openai_compatible",
        "base_url": "https://api.minimax.cn",
        "model_name": "MiniMax-H3",
    },
    {
        "label": "即梦同款 生图（走火山方舟）",
        "capability": "image",
        "provider_type": "openai_compatible",
        "base_url": "https://ark.cn-beijing.volces.com/api/v3",
        "model_name": "doubao-seedream-5-5-261028",
    },
    {
        "label": "即梦同款 生视频（走火山方舟）",
        "capability": "video",
        "provider_type": "openai_compatible",
        "base_url": "https://ark.cn-beijing.volces.com/api/v3",
        "model_name": "doubao-seedance-2-6-261215",
    },
    {
        "label": "Muse 生图（Meta）",
        "capability": "image",
        "provider_type": "openai_compatible",
        "base_url": "https://api.meta.ai/v1",
        "model_name": "muse-image-2.0",
    },
    {
        "label": "Muse 生视频（Meta）",
        "capability": "video",
        "provider_type": "openai_compatible",
        "base_url": "https://api.meta.ai/v1",
        "model_name": "muse-video-2.0",
    },
    {
        "label": "DeepSeek 文本拆解",
        "capability": "llm",
        "provider_type": "openai_compatible",
        "base_url": "https://api.deepseek.com",
        "model_name": "deepseek-flash",
    },
    {
        "label": "Gemini 兼容接口（文本）",
        "capability": "llm",
        "provider_type": "openai_compatible",
        "base_url": "https://generativelanguage.googleapis.com/v1beta/openai",
        "model_name": "gemini-4-hydrogen",
    },
    {
        "label": "硅基流动 Flux 文生图",
        "capability": "image",
        "provider_type": "openai_compatible",
        "base_url": "https://api.siliconflow.cn/v1",
        "model_name": "black-forest-labs/FLUX.1-schnell",
    },
    {
        "label": "本地 Ollama 大模型",
        "capability": "llm",
        "provider_type": "openai_compatible",
        "base_url": "http://127.0.0.1:11434/v1",
        "model_name": "qwen2.5:14b",
    },
    {
        "label": "本地 MuseTalk v1.5（对口型视频）",
        "capability": "video",
        "provider_type": "musetalk_local",
        "base_url": "D:\\MuseTalk",
        "model_name": "musetalk-v1.5",
    },
    {
        "label": "Edge 免费中文配音（云希）",
        "capability": "tts",
        "provider_type": "edge_tts",
        "base_url": "",
        "model_name": "zh-CN-YunxiNeural",
    },
]


@router.get("/presets")
def list_presets():
    return MODEL_PRESETS


@router.get("")
def list_models(db: Session = Depends(get_db)):
    items = db.query(ModelConfig).order_by(ModelConfig.capability.asc(), ModelConfig.is_default.desc(), ModelConfig.id.asc()).all()
    return [serialize_model(m) for m in items]


@router.post("")
def create_model(payload: ModelConfigCreate, db: Session = Depends(get_db)):
    if payload.is_default:
        db.query(ModelConfig).filter(ModelConfig.capability == payload.capability).update({"is_default": False})
    m = ModelConfig(
        name=payload.name.strip(),
        capability=payload.capability,
        provider_type=payload.provider_type,
        base_url=payload.base_url.strip(),
        api_key=payload.api_key.strip(),
        model_name=payload.model_name.strip(),
        extra_json=json.dumps(payload.extra or {}, ensure_ascii=False),
        is_default=payload.is_default,
    )
    db.add(m)
    db.commit()
    db.refresh(m)
    return serialize_model(m)


@router.patch("/{model_id}")
def update_model(model_id: int, payload: ModelConfigUpdate, db: Session = Depends(get_db)):
    m = db.query(ModelConfig).filter(ModelConfig.id == model_id).first()
    if not m:
        raise HTTPException(status_code=404, detail="模型配置不存在")
    data = payload.model_dump(exclude_unset=True)
    if data.get("is_default"):
        db.query(ModelConfig).filter(ModelConfig.capability == m.capability).update({"is_default": False})
    if "extra" in data:
        m.extra_json = json.dumps(data.pop("extra") or {}, ensure_ascii=False)
    # 如果前端传入空 api_key 且没有打算清空，保留原密钥
    if "api_key" in data and data["api_key"] == "":
        data.pop("api_key")
    for k, v in data.items():
        setattr(m, k, v)
    db.commit()
    db.refresh(m)
    return serialize_model(m)


@router.post("/{model_id}/set-default")
def set_default_model(model_id: int, db: Session = Depends(get_db)):
    m = db.query(ModelConfig).filter(ModelConfig.id == model_id).first()
    if not m:
        raise HTTPException(status_code=404, detail="模型配置不存在")
    db.query(ModelConfig).filter(ModelConfig.capability == m.capability).update({"is_default": False})
    m.is_default = True
    db.commit()
    db.refresh(m)
    return serialize_model(m)


@router.delete("/{model_id}")
def delete_model(model_id: int, db: Session = Depends(get_db)):
    m = db.query(ModelConfig).filter(ModelConfig.id == model_id).first()
    if not m:
        raise HTTPException(status_code=404, detail="模型配置不存在")
    db.delete(m)
    db.commit()
    return {"ok": True}


@router.post("/{model_id}/test")
async def test_model(model_id: int, db: Session = Depends(get_db)):
    m = db.query(ModelConfig).filter(ModelConfig.id == model_id).first()
    if not m:
        raise HTTPException(status_code=404, detail="模型配置不存在")
    return await test_model_connection(m)
