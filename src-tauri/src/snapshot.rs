use sqlx::{Connection, SqliteConnection, sqlite::SqliteConnectOptions};
use std::path::Path;
use tauri::Manager;

pub const VERSION: i64 = 2;

#[tauri::command]
pub async fn safety_snapshot(app: tauri::AppHandle) -> Result<(), String> {
    let database = app
        .path()
        .app_config_dir()
        .map_err(|e| e.to_string())?
        .join("rechess.db");
    let backups = app
        .path()
        .app_data_dir()
        .map_err(|e| e.to_string())?
        .join("backups");
    snapshot(&database, &backups)
        .await
        .map_err(|e| format!("The library could not be backed up before upgrading. {e}"))
}

async fn snapshot(
    database: &Path,
    backups: &Path,
) -> Result<(), Box<dyn std::error::Error + Send + Sync>> {
    if !database.try_exists()? {
        return Ok(());
    }
    let options = SqliteConnectOptions::new()
        .filename(database)
        .create_if_missing(false);
    let mut db = SqliteConnection::connect_with(&options).await?;
    let migrated: bool = sqlx::query_scalar(
        "SELECT EXISTS(SELECT 1 FROM sqlite_schema WHERE name='_sqlx_migrations')",
    )
    .fetch_one(&mut db)
    .await?;
    if !migrated {
        return Ok(());
    }
    let current: i64 =
        sqlx::query_scalar("SELECT COALESCE(MAX(version),0) FROM _sqlx_migrations WHERE success=1")
            .fetch_one(&mut db)
            .await?;
    if current > VERSION {
        return Err("The library was created with a newer ReChess version.".into());
    }
    if current > 0 && current < VERSION {
        std::fs::create_dir_all(backups)?;
        let name = backups.join(format!("before-v{VERSION}.db"));
        if !name.try_exists()? {
            let temp = backups.join(format!("before-v{VERSION}.tmp"));
            if temp.try_exists()? {
                std::fs::remove_file(&temp)?
            }
            sqlx::query("VACUUM INTO ?")
                .bind(temp.to_string_lossy().as_ref())
                .execute(&mut db)
                .await?;
            std::fs::rename(&temp, &name)?;
        }
    }
    db.close().await?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    #[tokio::test]
    async fn previous_version_is_snapshotted_once() {
        let root = std::env::temp_dir().join(format!(
            "rechess-test-{}-{}",
            std::process::id(),
            std::time::SystemTime::now()
                .duration_since(std::time::UNIX_EPOCH)
                .unwrap()
                .as_nanos()
        ));
        std::fs::create_dir_all(&root).unwrap();
        let file = root.join("library.db");
        let options = SqliteConnectOptions::new()
            .filename(&file)
            .create_if_missing(true);
        let mut db = SqliteConnection::connect_with(&options).await.unwrap();
        sqlx::raw_sql("CREATE TABLE _sqlx_migrations(version INTEGER,success INTEGER); INSERT INTO _sqlx_migrations VALUES(1,1);CREATE TABLE demo(text TEXT);INSERT INTO demo VALUES('preserved');").execute(&mut db).await.unwrap();
        snapshot(&file, &root).await.unwrap();
        sqlx::query("DELETE FROM demo")
            .execute(&mut db)
            .await
            .unwrap();
        db.close().await.unwrap();
        snapshot(&file, &root).await.unwrap();
        let mut saved = SqliteConnection::connect_with(
            &SqliteConnectOptions::new().filename(root.join(format!("before-v{VERSION}.db"))),
        )
        .await
        .unwrap();
        let text: String = sqlx::query_scalar("SELECT text FROM demo")
            .fetch_one(&mut saved)
            .await
            .unwrap();
        assert_eq!(text, "preserved");
        saved.close().await.unwrap();
        std::fs::remove_dir_all(root).unwrap();
    }
}
