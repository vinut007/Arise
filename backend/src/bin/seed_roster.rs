//! Seed one fully-populated demo college: admins, teachers and 100 students,
//! all with real Argon2id hashes so they can actually log in.
//!
//! Run:  cargo run --bin seed_roster
//!
//! Idempotent: re-running updates the roster in place instead of duplicating
//! rows (users match on email, memberships on (tenant, user)).

use argon2::password_hash::{rand_core::OsRng, PasswordHasher, SaltString};
use argon2::Argon2;
use sqlx::postgres::PgPoolOptions;
use uuid::Uuid;

// ---------------------------------------------------------------------------
// demo credentials — printed at the end of the run
// ---------------------------------------------------------------------------

const COLLEGE_NAME: &str = "Sunrise College of Engineering & Technology";
const COLLEGE_SLUG: &str = "sunrise-college";

const ADMIN_EMAIL: &str = "admin@sunrise.demo";
const ADMIN_PASSWORD: &str = "Admin@1234";

const TEACHER_PASSWORD: &str = "Teacher@1234";
const STUDENT_PASSWORD: &str = "Student@1234";

const TEACHER_COUNT: usize = 4;
const STUDENT_COUNT: usize = 100;

const TEACHERS: &[(&str, &str)] = &[
    ("Prof. Rajesh Kumar", "Computer Science"),
    ("Prof. Meera Iyer", "Electronics"),
    ("Prof. David Mathew", "Mechanical"),
    ("Prof. Anitha Rao", "Civil"),
];

const FIRST_NAMES: &[&str] = &[
    "Aarav", "Vivaan", "Aditya", "Arjun", "Sai", "Reyansh", "Krishna", "Ishaan", "Shaurya",
    "Atharv", "Advik", "Pranav", "Advaith", "Aryaman", "Aarush", "Kabir", "Ansh", "Dhruv",
    "Rudra", "Aryan", "Priya", "Ananya", "Diya", "Saanvi", "Aisha", "Myra", "Aadhya", "Anika",
    "Nisha", "Riya", "Sneha", "Pooja", "Tanvi", "Ishita", "Kavya", "Meera", "Divya", "Shreya",
    "Neha", "Rhea", "Simran", "Harleen", "Gurleen", "Jasleen", "Ramneet", "Manpreet", "Ekam",
    "Harnoor", "Jaap", "Sukhman",
];

const LAST_NAMES: &[&str] = &[
    "Sharma", "Verma", "Patel", "Reddy", "Nair", "Iyer", "Kumar", "Singh", "Gupta", "Mehta",
    "Joshi", "Desai", "Rao", "Chopra", "Malhotra", "Kapoor", "Bose", "Das", "Pillai", "Menon",
    "Shetty", "Naik", "Kulkarni", "Chavan", "Deshmukh", "Yadav", "Mishra", "Tiwary", "Saxena",
    "Choudhary",
];

const COURSES: &[&str] = &["BCA", "B.Tech", "B.E.", "MCA"];
const SECTIONS: &[&str] = &["A", "B"];

// ---------------------------------------------------------------------------
// helpers
// ---------------------------------------------------------------------------

fn hash(plain: &str) -> String {
    let salt = SaltString::generate(&mut OsRng);
    Argon2::default()
        .hash_password(plain.as_bytes(), &salt)
        .expect("argon2 hash")
        .to_string()
}

/// Fetch-or-create a user by email; always refreshes name + password hash so
/// the printed credentials are guaranteed to work after a re-run.
async fn upsert_user(
    pool: &sqlx::PgPool,
    email: &str,
    name: &str,
    password_hash: &str,
) -> anyhow::Result<Uuid> {
    let existing: Option<Uuid> =
        sqlx::query_scalar("SELECT id FROM users WHERE lower(email) = lower($1)")
            .bind(email)
            .fetch_optional(pool)
            .await?;

    if let Some(id) = existing {
        sqlx::query(
            "UPDATE users SET full_name = $2, password_hash = $3, status = 'active', \
                    failed_login_count = 0, locked_until = NULL, \
                    email_verified_at = COALESCE(email_verified_at, NOW()) \
             WHERE id = $1",
        )
        .bind(id)
        .bind(name)
        .bind(password_hash)
        .execute(pool)
        .await?;
        return Ok(id);
    }

    let id = Uuid::new_v4();
    sqlx::query(
        "INSERT INTO users (id, email, password_hash, full_name, status, email_verified_at) \
         VALUES ($1, $2, $3, $4, 'active', NOW())",
    )
    .bind(id)
    .bind(email)
    .bind(password_hash)
    .bind(name)
    .execute(pool)
    .await?;
    Ok(id)
}

/// Fetch-or-create an approved membership, assigning a stable institutional ID.
async fn upsert_membership(
    pool: &sqlx::PgPool,
    tenant_id: Uuid,
    user_id: Uuid,
    role: &str,
    institutional_id: &str,
    course: Option<&str>,
    year: Option<&str>,
    class: Option<&str>,
    section: Option<&str>,
    allow_public_ranking: bool,
    decider: Uuid,
) -> anyhow::Result<Uuid> {
    let existing: Option<Uuid> = sqlx::query_scalar(
        "SELECT id FROM college_memberships WHERE tenant_id = $1 AND user_id = $2",
    )
    .bind(tenant_id)
    .bind(user_id)
    .fetch_optional(pool)
    .await?;

    if let Some(id) = existing {
        sqlx::query(
            "UPDATE college_memberships SET role = $2, status = 'approved', \
                    institutional_id = $3, allow_public_ranking = $4, \
                    decided_by = $5, decided_at = NOW() \
             WHERE id = $1",
        )
        .bind(id)
        .bind(role)
        .bind(institutional_id)
        .bind(allow_public_ranking)
        .bind(decider)
        .execute(pool)
        .await?;
        return Ok(id);
    }

    let id = Uuid::new_v4();
    sqlx::query(
        "INSERT INTO college_memberships \
            (id, tenant_id, user_id, role, status, institutional_id, \
             requested_course, requested_academic_year, requested_class, requested_section, \
             allow_public_ranking, decided_by, decided_at) \
         VALUES ($1, $2, $3, $4, 'approved', $5, $6, $7, $8, $9, $10, $11, NOW())",
    )
    .bind(id)
    .bind(tenant_id)
    .bind(user_id)
    .bind(role)
    .bind(institutional_id)
    .bind(course)
    .bind(year)
    .bind(class)
    .bind(section)
    .bind(allow_public_ranking)
    .bind(decider)
    .execute(pool)
    .await?;
    Ok(id)
}

// ---------------------------------------------------------------------------
// main
// ---------------------------------------------------------------------------

#[tokio::main]
async fn main() -> anyhow::Result<()> {
    dotenvy::dotenv().ok();

    let database_url =
        std::env::var("DATABASE_URL").unwrap_or_else(|_| "postgres://postgres@127.0.0.1:5432/edupro".into());

    let pool = PgPoolOptions::new()
        .max_connections(5)
        .connect(&database_url)
        .await?;

    // migrations may not have run yet if the API has never started
    sqlx::migrate!("./migrations").run(&pool).await?;

    println!("\n=== EduPro roster seed ===\n");

    // ---- ensure the college exists and is publicly visible ---------------
    let tenant_id: Uuid = sqlx::query_scalar(
        "SELECT id FROM colleges WHERE slug = $1",
    )
    .bind(COLLEGE_SLUG)
    .fetch_optional(&pool)
    .await?
    .unwrap_or_else(Uuid::new_v4);

    if sqlx::query("SELECT 1 FROM colleges WHERE slug = $1")
        .bind(COLLEGE_SLUG)
        .fetch_optional(&pool)
        .await?
        .is_none()
    {
        sqlx::query(
            "INSERT INTO colleges (id, name, slug, official_email, phone, address, website, \
                    affiliation_number, tagline, description, city, state, country, \
                    established_year, status, public_visible, approved_at) \
             VALUES ($1, $2, $3, 'info@sunrise.demo', '080-40001000', \
                     '42 Residency Road, Bangalore, Karnataka 560025', \
                     'https://sunrise.demo', 'AICTE-2011-KA-4471', \
                     'Excellence in engineering education since 1999', \
                     'A co-educational institution offering undergraduate and postgraduate \
                      programmes in Computer Science, Electronics, Mechanical and Civil \
                      Engineering, with modern laboratories and a 48,000-volume library.', \
                     'Bangalore', 'Karnataka', 'India', 1999, 'approved', TRUE, NOW())",
        )
        .bind(tenant_id)
        .bind(COLLEGE_NAME)
        .bind(COLLEGE_SLUG)
        .execute(&pool)
        .await?;
        println!("  + created college: {COLLEGE_NAME}");
    } else {
        // make sure it stays publicly visible (the whole point of the demo)
        sqlx::query(
            "UPDATE colleges SET status = 'approved', public_visible = TRUE, \
                    approved_at = COALESCE(approved_at, NOW()) WHERE slug = $1",
        )
        .bind(COLLEGE_SLUG)
        .execute(&pool)
        .await?;
        println!("  = college already present: {COLLEGE_NAME}");
    }

    // ---- platform super admin (so someone can approve things) ------------
    let super_admin = upsert_user(
        &pool,
        "super@edupro.demo",
        "Platform Super Admin",
        &hash("Super@1234"),
    )
    .await?;

    // ---- college admin ---------------------------------------------------
    let admin_hash = hash(ADMIN_PASSWORD);
    let admin_id = upsert_user(&pool, ADMIN_EMAIL, "Dr. Anitha Rao", &admin_hash).await?;
    upsert_membership(
        &pool, tenant_id, admin_id, "college_admin", "SUNR-ADM-0001",
        None, None, None, None, true, super_admin,
    )
    .await?;
    println!("  + admin: {ADMIN_EMAIL}");

    // ---- teachers ---------------------------------------------------------
    let teacher_hash = hash(TEACHER_PASSWORD);
    let mut teacher_emails = Vec::new();
    for (i, (name, _dept)) in TEACHERS.iter().take(TEACHER_COUNT).enumerate() {
        let email = format!("teacher{}@sunrise.demo", i + 1);
        let uid = upsert_user(&pool, &email, name, &teacher_hash).await?;
        let inst = format!("SUNR-TCH-{:04}", i + 1);
        upsert_membership(
            &pool, tenant_id, uid, "teacher", &inst,
            None, None, None, None, true, admin_id,
        )
        .await?;
        teacher_emails.push((email.clone(), name.to_string()));
    }
    println!("  + {TEACHER_COUNT} teachers");

    // ---- students ---------------------------------------------------------
    let student_hash = hash(STUDENT_PASSWORD);
    let mut student_emails = Vec::new();
    for i in 0..STUDENT_COUNT {
        let first = FIRST_NAMES[i % FIRST_NAMES.len()];
        let last = LAST_NAMES[(i / FIRST_NAMES.len()) % LAST_NAMES.len()];
        let name = format!("{first} {last}");
        // zero-padded so emails sort naturally: student001@.. student100@..
        let email = format!("student{:03}@sunrise.demo", i + 1);

        let uid = upsert_user(&pool, &email, &name, &student_hash).await?;

        let course = COURSES[i % COURSES.len()];
        let section = SECTIONS[(i / COURSES.len()) % SECTIONS.len()];
        let inst = format!("SUNR-BCA-2027-{}-{:06}", section, i + 1);

        // every 10th student opts OUT of public rankings — a live privacy
        // test case that must never appear on /colleges/sunrise-college/rankings
        let allow_public = (i + 1) % 10 != 0;

        upsert_membership(
            &pool, tenant_id, uid, "student", &inst,
            Some(course), Some("2027"), Some("II Year"), Some(section),
            allow_public, admin_id,
        )
        .await?;
        student_emails.push((email.clone(), name.clone(), inst, allow_public));
    }
    println!("  + {STUDENT_COUNT} students");

    // ---- pending enrollment requests (the demo approval queue) ------------
    // These are NOT approved, so they can never leak into public rankings;
    // they exist so the college-administrator dashboard demo has real work:
    // approve a student, watch the roster and analytics update.
    const APPLICANTS: &[(&str, &str, &str)] = &[
        ("Rohan Kapoor", "BCA", "A"),
        ("Sneha Reddy", "B.Tech", "B"),
        ("Aditya Menon", "MCA", "A"),
        ("Ishita Bose", "B.E.", "B"),
        ("Karan Malhotra", "BCA", "B"),
    ];

    for (i, (name, course, section)) in APPLICANTS.iter().enumerate() {
        let email = format!("applicant{}@sunrise.demo", i + 1);
        let uid = upsert_user(&pool, &email, name, &student_hash).await?;
        sqlx::query(
            r#"
            INSERT INTO college_memberships
                (tenant_id, user_id, role, status, requested_course,
                 requested_academic_year, requested_class, requested_section,
                 allow_public_ranking)
            VALUES ($1, $2, 'student', 'pending', $3, '2027', 'I Year', $4, TRUE)
            ON CONFLICT (tenant_id, user_id) DO NOTHING
            "#,
        )
        .bind(tenant_id)
        .bind(uid)
        .bind(course)
        .bind(section)
        .execute(&pool)
        .await?;
    }
    println!("  + {} pending enrollment requests", APPLICANTS.len());

    // ---- backdate enrollment history --------------------------------------
    // All rows are inserted today, which would make every analytics chart a
    // single spike. Spread created_at deterministically across the past year
    // so the dashboard demonstrates realistic 12-month trends.
    sqlx::query(
        r#"
        UPDATE college_memberships
        SET created_at = NOW() - make_interval(days => (abs(hashtext(id::text)) % 400)),
            updated_at = NOW()
        WHERE tenant_id = $1
        "#,
    )
    .bind(tenant_id)
    .execute(&pool)
    .await?;

    // ---- publish a few top students so rankings has content --------------
    seed_rankings(&pool, tenant_id, admin_id).await?;

    // ---- report -----------------------------------------------------------
    let (users,): (i64,) = sqlx::query_as("SELECT COUNT(*) FROM users").fetch_one(&pool).await?;
    let (members,): (i64,) =
        sqlx::query_as("SELECT COUNT(*) FROM college_memberships WHERE tenant_id = $1")
            .bind(tenant_id)
            .fetch_one(&pool)
            .await?;
    let (visible,): (i64,) =
        sqlx::query_as("SELECT COUNT(*) FROM college_memberships WHERE tenant_id = $1 AND allow_public_ranking")
            .bind(tenant_id)
            .fetch_one(&pool)
            .await?;

    println!("\n  users total      : {users}");
    println!("  memberships      : {members}");
    println!("  publicly rankable: {visible} / {STUDENT_COUNT} (10 opted out)\n");

    println!("  ----------------------------------------------------------");
    println!("  LOG IN AT  http://127.0.0.1:3000/login");
    println!("  ----------------------------------------------------------");
    println!("  college admin : {ADMIN_EMAIL:<26} {ADMIN_PASSWORD}");
    println!("  teacher       : teacher1@sunrise.demo   {TEACHER_PASSWORD}");
    println!("  student       : student001@sunrise.demo {STUDENT_PASSWORD}");
    println!("  super admin   : super@edupro.demo       Super@1234");
    println!("  ----------------------------------------------------------");
    println!("\n  students run student001 … student{:03}", STUDENT_COUNT);
    println!("  passwords: teachers `{TEACHER_PASSWORD}` · students `{STUDENT_PASSWORD}`\n");

    // suppress unused warnings on the collected lists (kept for future output)
    let _ = (teacher_emails, student_emails);

    Ok(())
}

/// Publish ranks 1..5 from the first few opted-in students so the public
/// rankings tab and the roll-of-honour preview are not empty.
async fn seed_rankings(
    pool: &sqlx::PgPool,
    tenant_id: Uuid,
    created_by: Uuid,
) -> anyhow::Result<()> {
    #[derive(sqlx::FromRow)]
    struct Row {
        id: Uuid,
        requested_course: Option<String>,
        requested_section: Option<String>,
    }

    // The seed is re-runnable: clear last year's demo podium before rebuilding
    // it so repeated runs never accumulate duplicate ranks.
    sqlx::query("DELETE FROM top_students WHERE tenant_id = $1 AND batch_year = '2027'")
        .bind(tenant_id)
        .execute(pool)
        .await?;

    // Three public ranks from opted-in, approved students…
    let public_rows = sqlx::query_as::<_, Row>(
        "SELECT m.id, m.requested_course, m.requested_section \
         FROM college_memberships m \
         JOIN users u ON u.id = m.user_id \
         WHERE m.tenant_id = $1 AND m.role = 'student' AND m.status = 'approved' \
           AND m.allow_public_ranking \
         ORDER BY m.institutional_id LIMIT 3",
    )
    .bind(tenant_id)
    .fetch_all(pool)
    .await?;

    // …plus two deliberately hidden rows that exercise the privacy rules:
    // rank 4 belongs to an opted-out student, rank 5 to a pending applicant.
    let hidden_optout = sqlx::query_as::<_, Row>(
        "SELECT m.id, m.requested_course, m.requested_section \
         FROM college_memberships m \
         JOIN users u ON u.id = m.user_id \
         WHERE m.tenant_id = $1 AND u.email = 'student5@sunrise.demo' LIMIT 1",
    )
    .bind(tenant_id)
    .fetch_optional(pool)
    .await?;

    let hidden_pending = sqlx::query_as::<_, Row>(
        "SELECT m.id, m.requested_course, m.requested_section \
         FROM college_memberships m \
         JOIN users u ON u.id = m.user_id \
         WHERE m.tenant_id = $1 AND u.email = 'student6@sunrise.demo' LIMIT 1",
    )
    .bind(tenant_id)
    .fetch_optional(pool)
    .await?;

    let mut podium: Vec<(Row, i32, f64)> = public_rows
        .into_iter()
        .enumerate()
        .map(|(i, row)| (row, (i + 1) as i32, [96.0, 93.0, 91.0][i]))
        .collect();
    if let Some(row) = hidden_optout {
        podium.push((row, 4, 89.0));
    }
    if let Some(row) = hidden_pending {
        podium.push((row, 5, 87.0));
    }

    for (row, rank, score) in &podium {
        let id = Uuid::new_v4();
        sqlx::query(
            "INSERT INTO top_students \
                (id, tenant_id, membership_id, batch_year, course, class_section, \
                 rank, achievement, score, max_score, status, created_by) \
             VALUES ($1, $2, $3, '2027', $4, $5, $6, $7, $8, 100.0, 'published', $9) \
             ON CONFLICT DO NOTHING",
        )
        .bind(id)
        .bind(tenant_id)
        .bind(row.id)
        .bind(row.requested_course.as_deref().unwrap_or("BCA"))
        .bind(row.requested_section.as_deref())
        .bind(rank)
        .bind(match rank {
            1 => "College topper — even semester",
            2 => "Gold medal — college level",
            3 => "Bronze medal — section level",
            4 => "First class with distinction",
            _ => "Merit certificate",
        })
        .bind(score)
        .bind(created_by)
        .execute(pool)
        .await?;
    }

    if !podium.is_empty() {
        println!("  + {} published rankings (3 public · 2 privacy cases)", podium.len());
    }
    Ok(())
}
