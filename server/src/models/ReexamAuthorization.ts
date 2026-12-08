import mongoose, { Document, Schema } from 'mongoose';

export type ReexamAuthStatus = 'PENDING' | 'CONSUMED' | 'CANCELLED';

export interface IReexamAuthorization extends Document {
  studentId: mongoose.Types.ObjectId;
  moduleId: mongoose.Types.ObjectId;
  reason: string;
  authorizedBy: string;
  authorizedAt: Date;
  status: ReexamAuthStatus;
  attemptId?: mongoose.Types.ObjectId;
  previousResultStatus: 'PASS' | 'FAIL' | 'PENDING_REVIEW' | 'NOT_ATTEMPTED';
  previousScore?: number;
  previousMaxMarks?: number;
  createdAt: Date;
  updatedAt: Date;
}

const ReexamAuthorizationSchema = new Schema<IReexamAuthorization>(
  {
    studentId: { type: Schema.Types.ObjectId, ref: 'Student', required: true },
    moduleId: { type: Schema.Types.ObjectId, ref: 'Module', required: true },
    reason: { type: String, required: true, trim: true },
    authorizedBy: { type: String, required: true },
    authorizedAt: { type: Date, default: Date.now },
    status: { type: String, enum: ['PENDING', 'CONSUMED', 'CANCELLED'], default: 'PENDING' },
    attemptId: { type: Schema.Types.ObjectId, ref: 'ExamAttempt' },
    previousResultStatus: {
      type: String,
      enum: ['PASS', 'FAIL', 'PENDING_REVIEW', 'NOT_ATTEMPTED'],
      default: 'NOT_ATTEMPTED',
    },
    previousScore: { type: Number },
    previousMaxMarks: { type: Number },
  },
  { timestamps: true }
);

ReexamAuthorizationSchema.index({ studentId: 1, moduleId: 1, status: 1 });
ReexamAuthorizationSchema.index({ authorizedAt: -1 });

export const ReexamAuthorization = mongoose.model<IReexamAuthorization>(
  'ReexamAuthorization',
  ReexamAuthorizationSchema
);
