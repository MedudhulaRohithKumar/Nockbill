FROM python:3.13.18-slim

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1

WORKDIR /srv/nockbill-admin

COPY admin-console/backend/requirements.txt /srv/nockbill-admin/requirements.txt
RUN pip install --no-cache-dir -r /srv/nockbill-admin/requirements.txt

COPY backend/app /srv/nockbill-admin/app
COPY admin-console/backend /srv/nockbill-admin/admin_backend
COPY admin-console/frontend /srv/nockbill-admin/frontend

RUN useradd --create-home --uid 10001 nockadmin && chown -R nockadmin:nockadmin /srv/nockbill-admin
USER nockadmin

ENV PYTHONPATH=/srv/nockbill-admin:/srv/nockbill-admin/admin_backend \
    PORT=8090

EXPOSE 8090

CMD ["uvicorn", "admin_main:app", "--host", "0.0.0.0", "--port", "8090", "--proxy-headers"]
