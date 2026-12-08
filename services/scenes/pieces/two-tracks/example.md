# Two tracks

A house and its kitchen are built on two tracks at once, and come together when the kitchen is fitted.

Narration: "Foundations go in on site once the plans are approved, then the frame, then the roof. In the factory, the cabinets are built and the worktops cut. The two meet when the kitchen is fitted, and then the keys are handed over."

```scene
@0
run two-tracks h start="Plans approved" sides="On site|In the factory" left="Foundations|Frame|Roof" right="Cabinets built|Worktops cut" join="Kitchen fitted" then="Keys handed over" thing="House" when="@0,@0,@12,@15,@20,@25,@32,@38" w=1000 h=1150
```
