# Estudio de Voz Modular (v3) — TTS + Módulo Combinado STT y Evaluación

- **Módulo 1:** Texto a voz (TTS) local.
- **Módulo 2:** STT + Evaluación de pronunciación en una sola interfaz y flujo de trabajo.

## Ejecución en Windows PowerShell
```powershell
cd voz_a_texto_web_v3
python -m venv venv
.\venv\Scripts\Activate.ps1
pip install -r requirements.txt
python app.py
```
Abre `http://127.0.0.1:5000`.
