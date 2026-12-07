FROM python:3.12-slim

WORKDIR /app

COPY requirements.txt constraints-deploy.txt ./

RUN pip install --no-cache-dir \
    -i https://mirrors.cloud.tencent.com/pypi/simple/ \
    -r requirements.txt \
    -c constraints-deploy.txt

RUN pip check

COPY . .

CMD ["python", "-m", "uvicorn", "main:app", "--host", "0.0.0.0", "--port", "8000", "--workers", "1"]