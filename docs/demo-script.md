# Demo script

About five minutes. Reset the demo data first (Programme Officer, **Settings**). Use the role buttons on the sign-in page.

Lakshmi is 58, has diabetes and gets breathless climbing stairs. Her screening number is **HP-0412**.

1. **PHC Nurse.** Select **Add ECG** next to Lakshmi (HP-0412). Under "Use a demonstration ECG", choose *Flagged ECG (sample A)* and select **Use this ECG**. Point out that the nurse sees signal quality but not the AI flag. Choose **Dr. Arvind Raman** (the demo doctor login) and select **Send to doctor**.
2. **PHC Medical Officer.** In **My Patients**, select **Review ECG** next to Lakshmi. Show the ECG, the simulated flag and the suggested priority P2. Select **Approve referral**, then **Book Echo**. Pick a time and confirm.
3. **ASHA Worker** (use a phone or a narrow window). Open Lakshmi and select **Reminder delivered**. To show offline work, tap **Online**, turn on **Work offline**, record **Patient contacted**, then turn it off. The update is sent once.
4. **Echo Doctor.** On the Home page, select **Enter result** next to Lakshmi. Enter EF 35, findings and *Reduced pumping function (low EF)*. Confirm and select **Finalise and send**.
5. **PHC Medical Officer.** In **My Patients**, select **See Echo result** next to Lakshmi. Record that treatment has started.
6. **ASHA Worker.** Open Lakshmi and select **Follow-up complete**.
7. **PHC Medical Officer.** Open the notification and select **Close journey**.
8. **Programme Officer.** Show **Programme overview**, then **Capacity Management > Planning simulator**. Lower the Echo appointments to 1000 to show a shortage of 672 a day. Finish with **Reports and Audit > Audit Logs**.

The demo lets the Echo Doctor enter a result before the booked time, so you do not have to wait.

## Likely questions

- **Is the AI real?** No. It recognises the supplied sample files. A partner model can be connected through the ONNX adapter.
- **How accurate is it?** Accuracy has not been measured. The simulator uses planning assumptions.
- **What if the AI misses someone?** "Not flagged" never rules out heart disease. The doctor reviews every case, and the plan sets aside Echos to audit a share of not-flagged patients.
