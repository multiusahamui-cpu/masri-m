Taruh `rclone.conf` di folder ini (di VPS, jangan di-commit) untuk salinan cadangan off-site.
Contoh Cloudflare R2:

    [r2]
    type = s3
    provider = Cloudflare
    access_key_id = ...
    secret_access_key = ...
    endpoint = https://<ACCOUNT_ID>.r2.cloudflarestorage.com

Lalu isi `RCLONE_REMOTE=r2:masrim-backup` di `.env`.

Disarankan: bungkus dengan remote `crypt` agar nama & isi file (termasuk foto KTP/KYC) terenkripsi di R2.
Password crypt dibuat acak (`openssl rand -hex 24`), disimpan juga DI LUAR server (password manager),
lalu di-obscure: `docker compose run --rm --entrypoint rclone backup obscure <password>`.

    [r2crypt]
    type = crypt
    remote = r2:nama-bucket/masrim-backup
    password = <hasil obscure>
    password2 = <hasil obscure password kedua>

Lalu `RCLONE_REMOTE=r2crypt:` di `.env`. Bila bucket sudah ada dan token tidak boleh membuat bucket,
tambahkan `no_check_bucket = true` pada remote `[r2]`.

Uji pemulihan dari komputer lain (tanpa server): pasang rclone dengan konfigurasi yang sama,
`rclone copy r2crypt:db ./pulih`, lalu `age -d -i masrim-backup.key pulih/<file>.dump.age > masrim.dump`
dan `pg_restore -l masrim.dump` untuk memastikan arsip utuh.
