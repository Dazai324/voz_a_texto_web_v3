"""
Aplicación Web Modular (v3): TTS y Módulo Combinado STT + Evaluación de Pronunciación
---------------------------------------------------------------------------------------
Pestañas:
  1. Texto a voz (TTS)
  2. STT + Evaluación de pronunciación (flujo unificado en una sola interfaz)

Endpoints locales:
  - GET  /            -> Interfaz principal (templates/index.html)
  - GET  /api/health  -> Estado del servidor local
  - GET  /api/config  -> Carga preferencias desde config/config.json
  - POST /api/config  -> Guarda preferencias validadas en config/config.json
  - POST /api/eval    -> Comparación léxica aproximada entre referencia y STT
"""

from __future__ import annotations

import difflib
import json
import logging
import re
import sys
import unicodedata
from pathlib import Path
from typing import Any, Dict, List

from flask import Flask, jsonify, render_template, request

logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s [%(levelname)s] %(message)s",
    datefmt="%H:%M:%S",
    stream=sys.stdout,
)
logger = logging.getLogger("VozModularWebV3")

BASE_DIR = Path(__file__).resolve().parent
CONFIG_PATH = BASE_DIR / "config" / "config.json"

DEFAULT_CONFIG: Dict[str, Any] = {
    "tts_language": "es-ES",
    "tts_voice": "",
    "tts_rate": 1.0,
    "tts_volume": 1.0,
    "stt_pron_language": "es-ES",
    "stt_pron_device_id": "default",
    "stt_pron_model_rate": 0.9,
}

app = Flask(__name__, template_folder="templates", static_folder="static")


def load_config() -> Dict[str, Any]:
    CONFIG_PATH.parent.mkdir(parents=True, exist_ok=True)
    if not CONFIG_PATH.exists():
        save_config(DEFAULT_CONFIG)
        return dict(DEFAULT_CONFIG)
    try:
        data = json.loads(CONFIG_PATH.read_text(encoding="utf-8"))
        if not isinstance(data, dict):
            raise ValueError("config.json no es un objeto JSON válido.")
        merged = dict(DEFAULT_CONFIG)
        for key in DEFAULT_CONFIG:
            if key in data:
                merged[key] = data[key]
        return merged
    except (json.JSONDecodeError, ValueError, OSError) as exc:
        logger.warning("config.json inválido (%s). Restaurando valores por defecto.", exc)
        save_config(DEFAULT_CONFIG)
        return dict(DEFAULT_CONFIG)


def save_config(data: Dict[str, Any]) -> bool:
    try:
        CONFIG_PATH.parent.mkdir(parents=True, exist_ok=True)
        clean = dict(DEFAULT_CONFIG)
        for key in DEFAULT_CONFIG:
            if key in data:
                clean[key] = data[key]
        CONFIG_PATH.write_text(
            json.dumps(clean, indent=4, ensure_ascii=False),
            encoding="utf-8",
        )
        return True
    except OSError as exc:
        logger.error("Error al guardar config.json: %s", exc)
        return False


def _normalize_word(word: str) -> str:
    lowered = word.lower().strip()
    no_punct = re.sub(r"[^\wáéíóúüñ]", "", lowered, flags=re.UNICODE)
    nfkd = unicodedata.normalize("NFKD", no_punct)
    return "".join(c for c in nfkd if not unicodedata.combining(c))


def evaluate_pronunciation_text(reference: str, hypothesis: str) -> Dict[str, Any]:
    """
    Evaluación APROXIMADA basada en comparación léxica (difflib.SequenceMatcher)
    entre el texto de referencia y la transcripción STT.
    NO analiza fonemas, acento acústico ni articulación real.
    """
    ref_raw = [w for w in re.split(r"\s+", reference.strip()) if w]
    hyp_raw = [w for w in re.split(r"\s+", hypothesis.strip()) if w]

    ref_pairs = [(r, _normalize_word(r)) for r in ref_raw]
    hyp_pairs = [(h, _normalize_word(h)) for h in hyp_raw]

    ref_pairs = [(r, n) for r, n in ref_pairs if n]
    hyp_pairs = [(h, n) for h, n in hyp_pairs if n]

    r_tokens = [n for _, n in ref_pairs]
    h_tokens = [n for _, n in hyp_pairs]

    if not r_tokens:
        return {"error": "El texto de referencia está vacío."}

    matcher = difflib.SequenceMatcher(None, r_tokens, h_tokens)
    details: List[Dict[str, str]] = []
    correct_count = 0
    omitted_words: List[str] = []
    error_words: List[Dict[str, str]] = []
    extra_words: List[str] = []

    for tag, i1, i2, j1, j2 in matcher.get_opcodes():
        if tag == "equal":
            for idx in range(i1, i2):
                w = ref_pairs[idx][0]
                details.append({"word": w, "status": "correct", "note": "Reconocida correctamente"})
                correct_count += 1
        elif tag == "delete":
            for idx in range(i1, i2):
                w = ref_pairs[idx][0]
                details.append({"word": w, "status": "omitted", "note": "Omitida o no captada"})
                omitted_words.append(w)
        elif tag == "replace":
            ref_slice = ref_pairs[i1:i2]
            hyp_slice = hyp_pairs[j1:j2]
            max_len = max(len(ref_slice), len(hyp_slice))
            for k in range(max_len):
                if k < len(ref_slice) and k < len(hyp_slice):
                    r_w = ref_slice[k][0]
                    h_w = hyp_slice[k][0]
                    details.append({"word": r_w, "status": "error", "heard": h_w, "note": f"Reconocida como «{h_w}»"})
                    error_words.append({"expected": r_w, "heard": h_w})
                elif k < len(ref_slice):
                    r_w = ref_slice[k][0]
                    details.append({"word": r_w, "status": "omitted", "note": "Omitida o no captada"})
                    omitted_words.append(r_w)
                else:
                    extra_words.append(hyp_slice[k][0])
        elif tag == "insert":
            for idx in range(j1, j2):
                extra_words.append(hyp_pairs[idx][0])

    score = int(round((correct_count / len(r_tokens)) * 100))
    score = max(0, min(100, score))

    recommendations: List[str] = []
    if score == 100 and not extra_words:
        recommendations.append("Todas las palabras coincidieron con la transcripción STT (puntuación aproximada).")
        recommendations.append("Practica con una frase más larga o ajusta la velocidad del modelo para exigirte más.")
    else:
        if omitted_words:
            recommendations.append(
                f"Palabras omitidas o no captadas ({len(omitted_words)}): {', '.join(omitted_words[:6])}. "
                "Acerca el micrófono y vocaliza cada palabra."
            )
        if error_words:
            pairs = ", ".join(f"«{e['expected']}» → «{e['heard']}»" for e in error_words[:5])
            recommendations.append(
                f"Diferencias detectadas: {pairs}. Usa «Escuchar modelo» y repite lentamente."
            )
        if extra_words:
            recommendations.append(
                f"Palabras adicionales detectadas: {', '.join(extra_words[:6])}. Procura leer solo la frase de referencia."
            )
        if score < 60:
            recommendations.append("Baja la velocidad del modelo a 0.8x para escuchar el ritmo antes de volver a grabar.")

    return {
        "score": score,
        "approximate": True,
        "total_words": len(r_tokens),
        "correct_count": correct_count,
        "omitted_words": omitted_words,
        "error_words": error_words,
        "extra_words": extra_words,
        "details": details,
        "recommendations": recommendations,
        "disclaimer": (
            "Puntuación aproximada basada únicamente en comparación léxica entre referencia y STT. "
            "No evalúa fonemas, acento ni articulación acústica."
        ),
    }


@app.route("/")
def index() -> str:
    return render_template("index.html")


@app.route("/api/health", methods=["GET"])
def health() -> Any:
    return jsonify({"status": "ok", "service": "Voz Modular Web v3 (TTS + STT/Pronunciación)"})


@app.route("/api/config", methods=["GET"])
def get_config() -> Any:
    return jsonify(load_config())


@app.route("/api/config", methods=["POST"])
def update_config() -> Any:
    payload = request.get_json(silent=True)
    if not isinstance(payload, dict):
        return jsonify({"error": "JSON inválido."}), 400
    for key in ("tts_rate", "stt_pron_model_rate"):
        if key in payload:
            try:
                payload[key] = max(0.5, min(2.0, float(payload[key])))
            except (TypeError, ValueError):
                return jsonify({"error": f"Valor inválido en {key}."}), 400
    if "tts_volume" in payload:
        try:
            payload["tts_volume"] = max(0.0, min(1.0, float(payload["tts_volume"])))
        except (TypeError, ValueError):
            return jsonify({"error": "Valor inválido en tts_volume."}), 400
    if save_config(payload):
        return jsonify({"status": "saved", "config": load_config()})
    return jsonify({"error": "No se pudo guardar config.json."}), 500


@app.route("/api/eval", methods=["POST"])
def api_eval() -> Any:
    payload = request.get_json(silent=True)
    if not isinstance(payload, dict):
        return jsonify({"error": "JSON inválido."}), 400
    reference = str(payload.get("reference", "")).strip()
    hypothesis = str(payload.get("hypothesis", "")).strip()
    if not reference:
        return jsonify({"error": "Introduce una frase de referencia."}), 400
    if not hypothesis:
        return jsonify({"error": "Graba tu pronunciación o ingresa el texto reconocido antes de evaluar."}), 400
    return jsonify(evaluate_pronunciation_text(reference, hypothesis))


if __name__ == "__main__":
    logger.info("Iniciando servidor local en http://127.0.0.1:5000 ...")
    app.run(host="127.0.0.1", port=5000, debug=False, use_reloader=False)
