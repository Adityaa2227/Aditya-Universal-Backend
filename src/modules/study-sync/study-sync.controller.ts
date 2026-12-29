import { Request, Response, NextFunction } from 'express';
import { sendCreated, sendSuccess } from '../../core/utils/response';
import { MEMBERS, Username } from './study-sync.members';
import { sendNudge } from './study-sync.notifications';
import { sendNotify } from './study-sync.notify';
import { refineNote } from './study-sync.notes';
import * as push from './study-sync.push';
import { StudySyncService } from './study-sync.service';
import { EntriesQuery, EntryInput, NotifyInput, RefineNoteInput } from './study-sync.validation';
import { remindTask } from './study-sync.notifications';
import { createTask, deleteTask, listTasks, updateTask } from './study-sync.tasks';
import { CreateTaskInput, UpdateTaskInput } from './study-sync.validation';

const currentMember = (res: Response): Username => res.locals.member as Username;

export class StudySyncController {
  public static async login(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const { username, password } = req.body as { username: string; password: string };
      sendSuccess(res, await StudySyncService.login(username, password), 'Logged in');
    } catch (error) {
      next(error);
    }
  }

  public static async register(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const { username, password } = req.body as { username: Username; password: string };
      sendCreated(res, await StudySyncService.register(username, password), 'Account created');
    } catch (error) {
      next(error);
    }
  }

  public static async listTasks(_req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      sendSuccess(res, await listTasks());
    } catch (error) {
      next(error);
    }
  }

  public static async createTask(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const task = await createTask(currentMember(res), req.body as CreateTaskInput);
      sendCreated(res, task, 'Task added');
    } catch (error) {
      next(error);
    }
  }

  public static async updateTask(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const task = await updateTask(currentMember(res), req.params.id, req.body as UpdateTaskInput);
      sendSuccess(res, task, 'Task saved');
    } catch (error) {
      next(error);
    }
  }

  public static async deleteTask(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      await deleteTask(currentMember(res), req.params.id);
      sendSuccess(res, null, 'Task deleted');
    } catch (error) {
      next(error);
    }
  }

  public static async remindTask(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      sendSuccess(res, await remindTask(currentMember(res), req.params.id));
    } catch (error) {
      next(error);
    }
  }

  public static me(_req: Request, res: Response): void {
    const username = currentMember(res);
    sendSuccess(
      res,
      MEMBERS.find((m) => m.username === username),
    );
  }

  public static members(_req: Request, res: Response): void {
    sendSuccess(res, MEMBERS);
  }

  public static async publicKey(_req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      sendSuccess(res, { publicKey: await push.publicKey() });
    } catch (error) {
      next(error);
    }
  }

  public static async subscribe(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      await push.subscribe(currentMember(res), req.body);
      sendSuccess(res, null, 'Notifications on for this device');
    } catch (error) {
      next(error);
    }
  }

  public static async unsubscribe(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const { endpoint } = req.body as { endpoint: string };
      await push.unsubscribe(currentMember(res), endpoint);
      sendSuccess(res, null, 'Notifications off for this device');
    } catch (error) {
      next(error);
    }
  }

  public static async nudge(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      sendSuccess(res, await sendNudge(currentMember(res), req.params.username));
    } catch (error) {
      next(error);
    }
  }

  public static async notify(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const { to, context } = req.body as NotifyInput;
      sendSuccess(res, await sendNotify(currentMember(res), to, context ?? null));
    } catch (error) {
      next(error);
    }
  }

  public static async refineNote(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const { text } = req.body as RefineNoteInput;
      sendSuccess(res, { refined: await refineNote(currentMember(res), text) });
    } catch (error) {
      next(error);
    }
  }

  public static async listEntries(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      sendSuccess(res, await StudySyncService.listEntries(req.query as EntriesQuery));
    } catch (error) {
      next(error);
    }
  }

  public static async saveEntry(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const entry = await StudySyncService.saveEntry(
        currentMember(res),
        req.params.date,
        req.body as EntryInput,
      );
      sendSuccess(res, entry, 'Entry saved');
    } catch (error) {
      next(error);
    }
  }

  public static async month(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      sendSuccess(res, await StudySyncService.month(req.query.month as string | undefined));
    } catch (error) {
      next(error);
    }
  }

  public static async summary(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      sendSuccess(res, await StudySyncService.summary(req.query.month as string | undefined));
    } catch (error) {
      next(error);
    }
  }
}
