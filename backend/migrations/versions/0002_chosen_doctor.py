"""the doctor a nurse sends a screening to

Revision ID: 0002
Revises: 0001
"""
from alembic import op

revision = '0002'
down_revision = '0001'
branch_labels = None
depends_on = None


def upgrade() -> None:
    # Plain SQL on purpose: Alembic's batch mode would rebuild the table on SQLite, and dropping the
    # old copy could cascade into the records that point to it.
    op.execute("ALTER TABLE screenings ADD COLUMN assigned_doctor_id VARCHAR(36) REFERENCES users (id)")
    op.create_index(op.f('ix_screenings_assigned_doctor_id'), 'screenings', ['assigned_doctor_id'])
    # Cases already sent belong to the doctor who decided on them, or to the PHC's only doctor.
    op.execute("""
        UPDATE screenings SET assigned_doctor_id = COALESCE(
            (SELECT r.doctor_id FROM doctor_reviews r WHERE r.screening_id = screenings.id ORDER BY r.created_at DESC LIMIT 1),
            (SELECT MIN(u.id) FROM users u JOIN facility_assignments a ON a.user_id = u.id
             WHERE a.facility_id = screenings.facility_id AND u.role_code = 'medical_officer' AND u.is_active HAVING COUNT(*) = 1))
        WHERE submitted_at IS NOT NULL""")


def downgrade() -> None:
    op.drop_index(op.f('ix_screenings_assigned_doctor_id'), table_name='screenings')
    op.drop_column('screenings', 'assigned_doctor_id')
