"""
One-time setup for the R2 bucket: lets the app upload to it and read results
from the browser (CORS), and clears out anything left behind (lifecycle).

    R2_ACCOUNT_ID=... R2_ACCESS_KEY_ID=... R2_SECRET_ACCESS_KEY=... R2_BUCKET=... \
        python cloud/setup_r2.py https://alan1building.github.io http://localhost:5173
"""
import sys

from server import RESULT_DAYS, R2Storage

origins = sys.argv[1:] or ["https://alan1building.github.io"]
r2 = R2Storage.from_env()
r2.s3.put_bucket_cors(
    Bucket=r2.bucket,
    CORSConfiguration={
        "CORSRules": [
            {
                "AllowedOrigins": origins,
                "AllowedMethods": ["GET", "PUT", "HEAD"],
                "AllowedHeaders": ["*"],
                # The app needs each part's ETag to finish a multipart upload.
                "ExposeHeaders": ["ETag"],
                "MaxAgeSeconds": 3600,
            }
        ]
    },
)
r2.s3.put_bucket_lifecycle_configuration(
    Bucket=r2.bucket,
    LifecycleConfiguration={
        "Rules": [
            # Uploads someone started and never finished.
            {"ID": "abandoned-uploads", "Status": "Enabled", "Filter": {"Prefix": "uploads/"}, "AbortIncompleteMultipartUpload": {"DaysAfterInitiation": 2}},
            # Originals are deleted after processing; this catches any a failed job left behind.
            {"ID": "old-originals", "Status": "Enabled", "Filter": {"Prefix": "uploads/"}, "Expiration": {"Days": 3}},
            {"ID": "old-results", "Status": "Enabled", "Filter": {"Prefix": "results/"}, "Expiration": {"Days": RESULT_DAYS}},
        ]
    },
)
print(f"CORS set for {', '.join(origins)}; lifecycle rules set on {r2.bucket}")
